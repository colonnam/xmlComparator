use quick_xml::{events::Event, Reader};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::hash::{Hash, Hasher};
use wasm_bindgen::prelude::*;

#[derive(Debug, PartialEq, Eq, Hash)]
enum Content {
    Text(String),
    Child,
    Comment(String),
    ProcessingInstruction(String),
    DocType(String),
}

#[derive(Debug)]
struct Node {
    name: String,
    attrs: BTreeMap<String, String>,
    content: Vec<Content>,
    children: Vec<Node>,
    subtree_hash: u64,
    preserve_space: bool,
    offset: usize,
    line: usize,
    source_index: usize,
    same_name_index: usize,
    has_excluded_namesake: bool,
    root_has_default_ns: bool,
}
impl PartialEq for Node {
    fn eq(&self, other: &Self) -> bool {
        self.name == other.name
            && self.attrs == other.attrs
            && self.content == other.content
            && self.children == other.children
            && self.preserve_space == other.preserve_space
    }
}
impl Eq for Node {}

const XSI_TYPE: &str = "{http://www.w3.org/2001/XMLSchema-instance}type";

fn expanded_name(
    name: &str,
    namespaces: &HashMap<String, String>,
    element: bool,
) -> Result<String, String> {
    let (prefix, local) = match name.split_once(':') {
        Some((p, l)) if !p.is_empty() && !l.is_empty() && !l.contains(':') => (Some(p), l),
        Some(_) => return Err(format!("Nom XML invalide : {name}")),
        None => (None, name),
    };
    let uri = match prefix {
        Some("xml") => Some("http://www.w3.org/XML/1998/namespace"),
        Some(p) => Some(
            namespaces
                .get(p)
                .ok_or_else(|| format!("Préfixe XML non déclaré : {p}"))?
                .as_str(),
        ),
        None if element => namespaces.get("").map(String::as_str),
        None => None,
    };
    Ok(match uri {
        Some(u) if !u.is_empty() => format!("{{{u}}}{local}"),
        _ => local.to_string(),
    })
}

fn validate_xml_characters(value: &str) -> Result<(), String> {
    if let Some(ch) = value.chars().find(|&c| !matches!(c as u32, 0x9 | 0xA | 0xD | 0x20..=0xD7FF | 0xE000..=0xFFFD | 0x10000..=0x10FFFF)) {
        return Err(format!("Caractère interdit en XML 1.0 : U+{:04X}",ch as u32));
    }
    Ok(())
}

// Numeric references become characters in replacement text at declaration
// time. Named references are resolved only when the entity is used.
fn entity_declaration(raw: &str) -> Result<EntityDecl, String> {
    use xmlparser::XmlCharExt;
    validate_xml_characters(raw)?;
    let normalized = normalized_literal(raw, false);
    let mut remaining = normalized.as_ref();
    let mut replacement = String::new();
    while let Some(start) = remaining.find(['&', '%']) {
        replacement.push_str(&remaining[..start]);
        let tail = &remaining[start..];
        let end = tail
            .find(';')
            .ok_or("Référence incomplète dans une entité DTD")?;
        let name = &tail[1..end];
        if tail.starts_with('&') && name.starts_with('#') {
            let value = quick_xml::escape::unescape(&tail[..=end])
                .map_err(|e| format!("Référence DTD invalide : {e}"))?;
            validate_xml_characters(&value)?;
            replacement.push_str(&value);
        } else {
            replacement.push_str(&tail[..=end]);
            let mut chars = name.chars();
            if !chars.next().is_some_and(|c| c.is_xml_name_start())
                || !chars.all(|c| c.is_xml_name())
            {
                return Err("Nom de référence d’entité DTD invalide".into());
            }
        }
        remaining = &tail[end + 1..];
    }
    replacement.push_str(remaining);
    Ok(if raw.contains('%') {
        EntityDecl::ParameterReference
    } else {
        EntityDecl::Internal(replacement)
    })
}

enum EntityDecl {
    Internal(String),
    ParameterReference,
    External,
}

// Normalize literal whitespace before expanding references. Keep the parser on
// the original bytes so line numbers and offsets still refer to the input file.
fn normalized_literal(raw: &str, attribute: bool) -> std::borrow::Cow<'_, str> {
    use std::borrow::Cow;
    let text = if raw.contains('\r') {
        Cow::Owned(raw.replace("\r\n", "\n").replace('\r', "\n"))
    } else {
        Cow::Borrowed(raw)
    };
    if attribute && text.contains(['\t', '\n']) {
        Cow::Owned(text.replace(['\t', '\n'], " "))
    } else {
        text
    }
}

// La DTD est locale au document. Les ressources externes ne sont jamais
// ouvertes. Limiter travail et expansion évite les entités récursives ou explosives.
fn decode_entities(
    raw: &str,
    attribute: bool,
    entities: &HashMap<&str, EntityDecl>,
    stack: &mut Vec<String>,
    work: &mut usize,
    expanded: &mut usize,
) -> Result<String, String> {
    const MAX_ENTITY: usize = 1024 * 1024;
    if !stack.is_empty() {
        *work = work
            .checked_sub(raw.len())
            .ok_or("Limite de traitement des entités DTD dépassée")?;
        if raw.contains('<') {
            return Err(
                "Les entités DTD contenant du balisage ne sont pas prises en charge.".into(),
            );
        }
    }
    // Literal line endings in declarations were normalized before resolving
    // character references. A CR produced by &#13; must survive in text.
    let normalized = if stack.is_empty() {
        normalized_literal(raw, attribute)
    } else if attribute && raw.contains(['\t', '\n', '\r']) {
        std::borrow::Cow::Owned(raw.replace(['\t', '\n', '\r'], " "))
    } else {
        std::borrow::Cow::Borrowed(raw)
    };
    let mut out = String::new();
    let mut remaining = normalized.as_ref();
    while let Some(start) = remaining.find('&') {
        out.push_str(&remaining[..start]);
        let tail = &remaining[start..];
        let end = tail.find(';').ok_or("Référence d’entité XML incomplète")?;
        let reference = &tail[..=end];
        let name = &tail[1..end];
        if name.starts_with('#') || matches!(name, "amp" | "lt" | "gt" | "quot" | "apos") {
            let value = quick_xml::escape::unescape(reference)
                .map_err(|e| format!("Référence XML invalide : {e}"))?;
            out.push_str(&value);
        } else {
            if stack.len() >= 16 || stack.iter().any(|entry| entry == name) {
                return Err(format!("Entité DTD récursive ou trop profonde : {name}"));
            }
            match entities.get(name) {
                Some(EntityDecl::ParameterReference) => {
                    return Err("Les entités paramètres DTD ne sont pas prises en charge.".into())
                }
                Some(EntityDecl::External) => {
                    return Err(format!("Entité externe non chargée : {name}"))
                }
                Some(EntityDecl::Internal(value)) => {
                    stack.push(name.to_string());
                    let replacement =
                        decode_entities(value, attribute, entities, stack, work, expanded)?;
                    stack.pop();
                    *expanded = expanded
                        .checked_sub(replacement.len())
                        .ok_or("Limite d’expansion des entités DTD dépassée")?;
                    out.push_str(&replacement);
                }
                None => {
                    return Err(format!(
                    "Entité non déclarée ou disponible uniquement dans une DTD externe : {name}"
                ))
                }
            }
        }
        if !stack.is_empty() && out.len() > MAX_ENTITY {
            return Err("Entité DTD trop volumineuse".into());
        }
        remaining = &tail[end + 1..];
    }
    if !stack.is_empty() && out.len().saturating_add(remaining.len()) > MAX_ENTITY {
        return Err("Entité DTD trop volumineuse".into());
    }
    out.push_str(remaining);
    Ok(out)
}

fn append_text(content: &mut Vec<Content>, value: &str) {
    if value.is_empty() {
        return;
    }
    if let Some(Content::Text(last)) = content.last_mut() {
        last.push_str(value);
    } else {
        content.push(Content::Text(value.to_string()));
    }
}

#[derive(Debug)]
struct Outside {
    content: Content,
    offset: usize,
    line: usize,
}
fn dtd_has_attlist(value: &str) -> bool {
    let bytes = value.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i..].starts_with(b"<!--") {
            i += 4;
            while i < bytes.len() && !bytes[i..].starts_with(b"-->") {
                i += 1;
            }
            i = (i + 3).min(bytes.len());
        } else if bytes[i] == b'\'' || bytes[i] == b'"' {
            let quote = bytes[i];
            i += 1;
            while i < bytes.len() && bytes[i] != quote {
                i += 1;
            }
            i = (i + 1).min(bytes.len());
        } else if bytes[i..].starts_with(b"<!ATTLIST") {
            return true;
        } else {
            i += 1;
        }
    }
    false
}

#[derive(Debug)]
struct Document {
    root: Node,
    prologue: Vec<Outside>,
    epilogue: Vec<Outside>,
    doctype: Option<Outside>,
    dtd_incomplete: bool,
}

fn parse(input: &str) -> Result<Document, String> {
    let mut dtd_range = None;
    let mut doctype_name: Option<String> = None;
    let mut dtd_incomplete = false;
    let mut entities: HashMap<&str, EntityDecl> = HashMap::new();
    for token in xmlparser::Tokenizer::from(input) {
        match token.map_err(|error| format!("XML invalide : {error}"))? {
            xmlparser::Token::ProcessingInstruction { target, .. }
                if target.as_str().eq_ignore_ascii_case("xml") =>
            {
                return Err(
                    "XML invalide : la cible xml est réservée à la déclaration XML.".into(),
                );
            }
            xmlparser::Token::DtdStart {
                name,
                external_id,
                span,
            }
            | xmlparser::Token::EmptyDtd {
                name,
                external_id,
                span,
            } => {
                dtd_range = Some(span.range());
                doctype_name = Some(name.as_str().to_string());
                dtd_incomplete |= external_id.is_some();
            }
            xmlparser::Token::DtdEnd { span } => {
                dtd_range.as_mut().ok_or("Fin de DTD inattendue")?.end = span.end();
            }
            xmlparser::Token::EntityDeclaration {
                name,
                definition,
                span,
            } => {
                let declaration = match definition {
                    xmlparser::EntityDefinition::EntityValue(value) => {
                        entity_declaration(value.as_str())?
                    }
                    xmlparser::EntityDefinition::ExternalId(_) => EntityDecl::External,
                };
                if span
                    .as_str()
                    .trim_start_matches("<!ENTITY")
                    .trim_start()
                    .starts_with('%')
                {
                    dtd_incomplete = true;
                } else {
                    if entities.len() >= 4096 {
                        return Err("Trop de déclarations d’entités DTD".into());
                    }
                    entities.entry(name.as_str()).or_insert(declaration);
                }
            }
            _ => {}
        }
    }
    // xmlparser knows the exact DOCTYPE span, including quoted '>' characters.
    // Read the surrounding XML separately and retain original source offsets.
    let prefix_end = dtd_range.as_ref().map_or(input.len(), |range| range.start);
    let mut reader = Reader::from_str(&input[..prefix_end]);
    let mut base = 0;
    let mut stack: Vec<Node> = Vec::new();
    let mut scopes: Vec<HashMap<String, String>> = Vec::new();
    let mut root = None;
    let mut prologue = Vec::new();
    let mut epilogue = Vec::new();
    let mut doctype = None;
    let mut entity_work = 8 * 1024 * 1024;
    let mut entity_expansion = 8 * 1024 * 1024;
    let bytes = input.as_bytes();
    let newlines: Vec<usize> = bytes
        .iter()
        .enumerate()
        .filter_map(|(i, &b)| {
            (b == b'\r' || (b == b'\n' && (i == 0 || bytes[i - 1] != b'\r'))).then_some(i)
        })
        .collect();
    loop {
        let offset = base + reader.buffer_position() as usize;
        let line = newlines.partition_point(|&i| i < offset) + 1;
        let event = reader.read_event().map_err(|e| {
            format!(
                "XML invalide à l’octet {} : {e}",
                base + reader.error_position() as usize
            )
        })?;
        match event {
            Event::Start(ref e) | Event::Empty(ref e) => {
                if stack.len() >= 512 {
                    return Err("Profondeur XML supérieure à 512 éléments".into());
                }
                let mut scope = scopes.last().cloned().unwrap_or_default();
                let mut raw_attrs = Vec::new();
                for a in e.attributes() {
                    let a = a.map_err(|e| e.to_string())?;
                    let key = std::str::from_utf8(a.key.as_ref())
                        .map_err(|e| e.to_string())?
                        .to_string();
                    let raw = std::str::from_utf8(a.value.as_ref()).map_err(|e| e.to_string())?;
                    let value = decode_entities(
                        raw,
                        true,
                        &entities,
                        &mut Vec::new(),
                        &mut entity_work,
                        &mut entity_expansion,
                    )?;
                    validate_xml_characters(&value)?;
                    const XML_URI: &str = "http://www.w3.org/XML/1998/namespace";
                    const XMLNS_URI: &str = "http://www.w3.org/2000/xmlns/";
                    if key == "xmlns" {
                        if value == XML_URI || value == XMLNS_URI {
                            return Err("Espace de noms par défaut réservé".into());
                        }
                        scope.insert(String::new(), value);
                    } else if let Some(prefix) = key.strip_prefix("xmlns:") {
                        if prefix == "xmlns"
                            || value.is_empty()
                            || value == XMLNS_URI
                            || (prefix == "xml" && value != XML_URI)
                            || (prefix != "xml" && value == XML_URI)
                        {
                            return Err(format!("Déclaration d’espace de noms invalide : {key}"));
                        }
                        scope.insert(prefix.to_string(), value);
                    } else {
                        raw_attrs.push((key, value));
                    }
                }
                let name = std::str::from_utf8(e.name().as_ref())
                    .map_err(|e| e.to_string())?
                    .to_string();
                if stack.is_empty()
                    && root.is_none()
                    && doctype_name
                        .as_deref()
                        .is_some_and(|expected| expected != name)
                {
                    return Err("Le nom du DOCTYPE ne correspond pas à l’élément racine.".into());
                }
                let name = expanded_name(&name, &scope, true)?;
                let mut attrs = BTreeMap::new();
                for (key, value) in raw_attrs {
                    let key = expanded_name(&key, &scope, false)?;
                    // xsi:type is a QName, including when its prefix is inherited.
                    // Keep unresolved values visible for the separate XSD validator.
                    let value = if key == XSI_TYPE {
                        let qname = value.trim_matches([' ', '\t', '\r', '\n']);
                        expanded_name(qname, &scope, true).unwrap_or(value)
                    } else {
                        value
                    };
                    if attrs.insert(key, value).is_some() {
                        return Err("Attribut dupliqué".into());
                    }
                }
                let preserve_space = match attrs
                    .get("{http://www.w3.org/XML/1998/namespace}space")
                    .map(String::as_str)
                {
                    Some("preserve") => true,
                    Some("default") => false,
                    Some(_) => return Err("Valeur xml:space invalide".into()),
                    None => stack.last().map(|n| n.preserve_space).unwrap_or(false),
                };
                let source_index = stack.last().map_or(0, |parent| parent.children.len());
                let root_has_default_ns = stack.first().map_or_else(
                    || scope.get("").is_some_and(|uri| !uri.is_empty()),
                    |root| root.root_has_default_ns,
                );
                let node = Node {
                    name,
                    attrs,
                    root_has_default_ns,
                    content: Vec::new(),
                    children: Vec::new(),
                    subtree_hash: 0,
                    preserve_space,
                    offset,
                    line,
                    source_index,
                    same_name_index: 0,
                    has_excluded_namesake: false,
                };
                if matches!(event, Event::Empty(_)) {
                    if let Some(parent) = stack.last_mut() {
                        parent.content.push(Content::Child);
                        parent.children.push(node)
                    } else if root.replace(node).is_some() {
                        return Err("Plusieurs éléments racines".into());
                    }
                } else {
                    stack.push(node);
                    scopes.push(scope);
                }
            }
            Event::End(_) => {
                let node = stack.pop().ok_or("Balise fermante inattendue")?;
                scopes.pop();
                if let Some(parent) = stack.last_mut() {
                    parent.content.push(Content::Child);
                    parent.children.push(node)
                } else if root.replace(node).is_some() {
                    return Err("Plusieurs éléments racines".into());
                }
            }
            Event::Text(e) => {
                let raw = std::str::from_utf8(e.as_ref()).map_err(|e| e.to_string())?;
                let value = decode_entities(
                    raw,
                    false,
                    &entities,
                    &mut Vec::new(),
                    &mut entity_work,
                    &mut entity_expansion,
                )?;
                validate_xml_characters(&value)?;
                if let Some(node) = stack.last_mut() {
                    append_text(&mut node.content, &value);
                } else if !value.trim().is_empty() {
                    return Err("Texte hors de la racine".into());
                }
            }
            Event::CData(e) => {
                let value = std::str::from_utf8(e.as_ref()).map_err(|e| e.to_string())?;
                let value = normalized_literal(value, false);
                if let Some(node) = stack.last_mut() {
                    append_text(&mut node.content, &value)
                } else {
                    return Err("CDATA hors de la racine".into());
                }
            }
            Event::Comment(e) => {
                let value = std::str::from_utf8(e.as_ref()).map_err(|e| e.to_string())?;
                let value = normalized_literal(value, false);
                if let Some(node) = stack.last_mut() {
                    node.content.push(Content::Comment(value.to_string()));
                } else {
                    let entry = Outside {
                        content: Content::Comment(value.to_string()),
                        offset,
                        line,
                    };
                    if root.is_some() {
                        epilogue.push(entry)
                    } else {
                        prologue.push(entry)
                    }
                }
            }
            Event::PI(e) => {
                // The separator after PITarget is not part of the instruction data.
                let target = std::str::from_utf8(e.target()).map_err(|e| e.to_string())?;
                let data = std::str::from_utf8(e.content())
                    .map_err(|e| e.to_string())?
                    .trim_start_matches([' ', '\t', '\n', '\r']);
                let value = if data.is_empty() {
                    target.to_owned()
                } else {
                    format!("{target} {}", normalized_literal(data, false))
                };
                if let Some(node) = stack.last_mut() {
                    node.content.push(Content::ProcessingInstruction(value));
                } else {
                    let entry = Outside {
                        content: Content::ProcessingInstruction(value),
                        offset,
                        line,
                    };
                    if root.is_some() {
                        epilogue.push(entry)
                    } else {
                        prologue.push(entry)
                    }
                }
            }
            Event::Eof if dtd_range.is_some() => {
                let range = dtd_range.take().unwrap();
                let value = input[range.start + "<!DOCTYPE".len()..range.end - 1].trim_start();
                dtd_incomplete |= dtd_has_attlist(value);
                doctype = Some(Outside {
                    content: Content::DocType(normalized_literal(value, false).into_owned()),
                    offset: range.start,
                    line,
                });
                base = range.end;
                reader = Reader::from_str(&input[base..]);
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if !stack.is_empty() {
        return Err("Document XML incomplet".into());
    }
    let mut root = root.ok_or("Document XML vide")?;
    assign_sibling_ranks(&mut root);
    Ok(Document {
        root,
        prologue,
        epilogue,
        doctype,
        dtd_incomplete,
    })
}

fn assign_sibling_ranks(parent: &mut Node) {
    let mut ranks: HashMap<String, usize> = HashMap::new();
    for child in &mut parent.children {
        let rank = ranks.entry(child.name.clone()).or_default();
        *rank += 1;
        child.same_name_index = *rank;
        assign_sibling_ranks(child);
    }
}

#[derive(Serialize, Debug)]
struct Candidate {
    line: usize,
    offset: usize,
    sibling_position: usize,
    preview: String,
}

fn short(value: &str, limit: usize) -> String {
    let mut chars = value.chars();
    let mut result: String = chars.by_ref().take(limit).collect();
    if chars.next().is_some() {
        result.push('…');
    }
    result
}
fn candidate(node: &Node) -> Candidate {
    let mut preview = format!("<{}", short(&node.name, 40));
    for (name, value) in node.attrs.iter().take(3) {
        preview.push_str(&format!(" {}=\"{}\"", short(name, 40), short(value, 40)));
    }
    if node.attrs.len() > 3 {
        preview.push_str(" …");
    }
    preview.push('>');
    if let Some(Content::Text(text)) = node
        .content
        .iter()
        .find(|c| matches!(c,Content::Text(t) if !t.trim().is_empty()))
    {
        preview.push_str(&short(text.trim(), 60));
    }
    Candidate {
        line: node.line,
        offset: node.offset,
        sibling_position: node.source_index + 1,
        preview,
    }
}
fn candidates(parent: &Node, indices: &[usize]) -> Vec<Candidate> {
    indices
        .iter()
        .map(|&i| candidate(&parent.children[i]))
        .collect()
}

#[derive(Serialize, Debug)]
struct Change {
    kind: String,
    path: String,
    before: Option<String>,
    after: Option<String>,
    detail: String,
    before_line: Option<usize>,
    after_line: Option<usize>,
    before_context: Option<String>,
    after_context: Option<String>,
    before_position: Option<Vec<usize>>,
    after_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    before_parent_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    after_parent_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    before_previous_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    before_next_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    content_pairs: Option<Vec<(usize, usize)>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    after_path: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    cross_parent: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    destination_before_parent_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_after_parent_position: Option<Vec<usize>>,
    matched_by: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    before_candidates: Option<Vec<Candidate>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    after_candidates: Option<Vec<Candidate>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    before_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    after_offset: Option<usize>,
    #[serde(skip)]
    before_parent_offset: Option<usize>,
    #[serde(skip)]
    after_parent_offset: Option<usize>,
    #[serde(skip)]
    before_previous_offset: Option<usize>,
    #[serde(skip)]
    before_next_offset: Option<usize>,
    #[serde(skip)]
    destination_before_parent_offset: Option<usize>,
    #[serde(skip)]
    source_after_parent_offset: Option<usize>,
}
#[allow(clippy::too_many_arguments)]
fn change(
    out: &mut Vec<Change>,
    kind: &str,
    path: String,
    before: Option<String>,
    after: Option<String>,
    detail: &str,
    old: Option<&Node>,
    new: Option<&Node>,
) {
    out.push(Change {
        kind: kind.into(),
        path,
        before,
        after,
        detail: detail.into(),
        before_line: old.map(|n| n.line),
        after_line: new.map(|n| n.line),
        before_context: None,
        after_context: None,
        before_position: None,
        after_position: None,
        before_parent_position: None,
        after_parent_position: None,
        before_previous_position: None,
        before_next_position: None,
        content_pairs: None,
        after_path: None,
        cross_parent: false,
        destination_before_parent_position: None,
        source_after_parent_position: None,
        matched_by: None,
        before_candidates: None,
        after_candidates: None,
        before_offset: old.map(|n| n.offset),
        after_offset: new.map(|n| n.offset),
        before_parent_offset: None,
        after_parent_offset: None,
        before_previous_offset: None,
        before_next_offset: None,
        destination_before_parent_offset: None,
        source_after_parent_offset: None,
    });
}

fn xml_whitespace_only(text: &str) -> bool {
    text.chars().all(|c| matches!(c, ' ' | '\t' | '\r' | '\n'))
}

fn relevant_content(node: &Node, ignore_ws: bool) -> impl Iterator<Item = &Content> {
    // A preserved whitespace-only text node has a position relative to children.
    let mixed = node.content.iter().any(|c| {
        matches!(c, Content::Text(t)
        if node.preserve_space || !ignore_ws || !xml_whitespace_only(t))
    });
    let has_ordered_non_child = node
        .content
        .iter()
        .any(|c| matches!(c, Content::Comment(_) | Content::ProcessingInstruction(_)));
    node.content.iter().filter(move |c| {
        !matches!(c, Content::Child if !mixed && !has_ordered_non_child)
            && !matches!(c, Content::Text(t) if ignore_ws && !node.preserve_space && !mixed && !node.children.is_empty() && xml_whitespace_only(t))
    })
}

fn readable_content(content: &Content) -> String {
    match content {
        Content::Text(value) => value.clone(),
        Content::Comment(value) => format!("<!--{value}-->"),
        Content::ProcessingInstruction(value) => format!("<?{value}?>"),
        Content::DocType(value) => format!("<!DOCTYPE {value}>"),
        Content::Child => "Élément".into(),
    }
}

fn ordered_content(
    node: &Node,
    ignore_ws: bool,
    paired_children: &HashMap<usize, usize>,
) -> (Vec<String>, Vec<String>) {
    let mut child_index = 0;
    let mut keys = Vec::new();
    let mut rendered = Vec::new();
    // Compare whitespace by slot, and compare the set of paired elements
    // between two fixed markers. A move inside a gap is already reported.
    let mut run: Vec<(usize, String)> = Vec::new();
    let mut slots = Vec::new();
    fn flush(
        run: &mut Vec<(usize, String)>,
        slots: &mut Vec<usize>,
        keys: &mut [String],
        rendered: &mut [String],
    ) {
        run.sort_unstable_by_key(|(pair, _)| *pair);
        for (index, (pair, display)) in slots.drain(..).zip(run.drain(..)) {
            keys[index] = format!("Child({pair})");
            rendered[index] = display;
        }
    }
    for content in relevant_content(node, ignore_ws) {
        match content {
            Content::Child => {
                let child = &node.children[child_index];
                if let Some(pair) = paired_children.get(&child.source_index) {
                    slots.push(keys.len());
                    keys.push(String::new());
                    rendered.push(String::new());
                    run.push((*pair, format!("<{}>", xpath_element(child))));
                }
                child_index += 1;
            }
            other => {
                if !matches!(other, Content::Text(t) if xml_whitespace_only(t)) {
                    flush(&mut run, &mut slots, &mut keys, &mut rendered);
                }
                keys.push(format!("{other:?}"));
                rendered.push(readable_content(other));
            }
        }
    }
    flush(&mut run, &mut slots, &mut keys, &mut rendered);
    (keys, rendered)
}

fn calculate_fingerprint(node: &Node, ignore_ws: bool) -> u64 {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    node.name.hash(&mut hash);
    node.attrs.hash(&mut hash);
    for content in relevant_content(node, ignore_ws) {
        content.hash(&mut hash);
    }
    for child in &node.children {
        child.subtree_hash.hash(&mut hash);
    }
    hash.finish()
}

fn index_fingerprints(node: &mut Node, ignore_ws: bool) -> u64 {
    for child in &mut node.children {
        index_fingerprints(child, ignore_ws);
    }
    node.subtree_hash = calculate_fingerprint(node, ignore_ws);
    node.subtree_hash
}

fn equivalent(a: &Node, b: &Node, ignore_ws: bool) -> bool {
    a.subtree_hash == b.subtree_hash
        && a.name == b.name
        && a.attrs == b.attrs
        && relevant_content(a, ignore_ws).eq(relevant_content(b, ignore_ws))
        && a.children.len() == b.children.len()
        && a.children
            .iter()
            .zip(&b.children)
            .all(|(x, y)| equivalent(x, y, ignore_ws))
}

// Automatic keys are restricted to common identifier names and must be present
// and unique on both sides of a sibling group.
fn detect_keys(a: &Node, b: &Node) -> HashMap<String, String> {
    let mut groups: HashMap<&str, (Vec<&Node>, Vec<&Node>)> = HashMap::new();
    for node in &a.children {
        groups.entry(&node.name).or_default().0.push(node);
    }
    for node in &b.children {
        groups.entry(&node.name).or_default().1.push(node);
    }
    let mut result = HashMap::new();
    for (name, (left, right)) in groups {
        if left.is_empty() || right.is_empty() {
            continue;
        }
        for candidate in [
            "id",
            "{http://www.w3.org/XML/1998/namespace}id",
            "uuid",
            "code",
            "key",
        ] {
            let mut l = HashSet::new();
            let mut r = HashSet::new();
            let left_valid = left.iter().all(|n| {
                n.attrs
                    .get(candidate)
                    .is_some_and(|v| !v.is_empty() && l.insert(v))
            });
            let right_valid = right.iter().all(|n| {
                n.attrs
                    .get(candidate)
                    .is_some_and(|v| !v.is_empty() && r.insert(v))
            });
            if left_valid && right_valid {
                result.insert(name.to_string(), candidate.to_string());
                break;
            }
        }
    }
    result
}

fn xpath_literal(value: &str) -> String {
    // XPath normalizes line endings and single-line inputs strip them.
    if value.contains(['\r', '\n', '\t']) {
        let mut parts = Vec::new();
        let mut start = 0;
        for (i, ch) in value.match_indices(['\r', '\n', '\t']) {
            if i > start {
                parts.push(xpath_literal(&value[start..i]));
            }
            parts.push(format!("codepoints-to-string({})", ch.as_bytes()[0]));
            start = i + 1;
        }
        if start < value.len() {
            parts.push(xpath_literal(&value[start..]));
        }
        if parts.len() == 1 {
            return parts.pop().unwrap();
        }
        return format!("concat({})", parts.join(", "));
    }
    if !value.contains('\'') {
        return format!("'{}'", value);
    }
    if !value.contains('"') {
        return format!("\"{}\"", value);
    }
    let parts: Vec<String> = value.split('\'').map(|s| format!("'{}'", s)).collect();
    format!("concat({})", parts.join(", \"'\", "))
}

fn xpath_name(name: &str) -> String {
    name.strip_prefix('{')
        .and_then(|rest| rest.split_once('}'))
        .map_or_else(
            || name.to_string(),
            |(uri, local)| format!("Q{{{uri}}}{local}"),
        )
}

fn xpath_element(node: &Node) -> String {
    if node.root_has_default_ns && !node.name.starts_with('{') {
        format!("Q{{}}{}", node.name)
    } else {
        xpath_name(&node.name)
    }
}

fn xpath_path_part(node: &Node, keys: Option<&[String]>) -> String {
    let name = xpath_element(node);
    // A key unique in the filtered group may select hidden siblings in the original.
    if let Some(keys) =
        keys.filter(|keys| !node.has_excluded_namesake && !keys.iter().any(|k| k == XSI_TYPE))
    {
        let conditions = keys
            .iter()
            .map(|key| format!("@{}={}", xpath_name(key), xpath_literal(&node.attrs[key])))
            .collect::<Vec<_>>()
            .join(" and ");
        format!("{name}[{conditions}]")
    } else {
        format!("{name}[{}]", node.same_name_index)
    }
}

#[allow(clippy::too_many_arguments)]
fn compare_nodes(
    a: &Node,
    b: &Node,
    path: &str,
    after_path: &str,
    key: &str,
    ignore_ws: bool,
    matched_by: Option<&str>,
    out: &mut Vec<Change>,
) {
    let direct_start = out.len();
    if equivalent(a, b, ignore_ws) {
        return;
    }
    if a.name != b.name {
        change(
            out,
            "modified",
            path.into(),
            Some(a.name.clone()),
            Some(b.name.clone()),
            "Nom de l’élément",
            Some(a),
            Some(b),
        );
    }
    for k in a
        .attrs
        .keys()
        .chain(b.attrs.keys())
        .collect::<BTreeSet<_>>()
    {
        if a.attrs.get(k) != b.attrs.get(k) {
            change(
                out,
                "modified",
                format!("{path}/@{}", xpath_name(k)),
                a.attrs.get(k).cloned(),
                b.attrs.get(k).cloned(),
                "Attribut",
                Some(a),
                Some(b),
            );
        }
    }
    for item in &mut out[direct_start..] {
        item.matched_by = matched_by.map(str::to_string);
    }
    if path != after_path {
        for item in &mut out[direct_start..] {
            if item.kind == "modified" {
                if let Some(suffix) = item.path.strip_prefix(path) {
                    item.after_path = Some(format!("{after_path}{suffix}"));
                }
            }
        }
    }
    let manual_keys: Vec<String> = key
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let auto_keys = if manual_keys.is_empty() {
        detect_keys(a, b)
    } else {
        HashMap::new()
    };
    let get_keys = |n: &Node| -> Option<Vec<String>> {
        if manual_keys.is_empty() {
            auto_keys.get(&n.name).map(|name| vec![name.clone()])
        } else {
            Some(manual_keys.clone())
        }
    };
    let key_value = |n: &Node| -> Option<Vec<String>> {
        let keys = get_keys(n)?;
        keys.iter().map(|k| n.attrs.get(k).cloned()).collect()
    };
    let mut keys_a: BTreeMap<(String, Vec<String>), Vec<usize>> = BTreeMap::new();
    let mut keys_b: BTreeMap<(String, Vec<String>), Vec<usize>> = BTreeMap::new();
    for (i, n) in a.children.iter().enumerate() {
        if let Some(v) = key_value(n) {
            keys_a.entry((n.name.clone(), v)).or_default().push(i)
        }
    }
    for (i, n) in b.children.iter().enumerate() {
        if let Some(v) = key_value(n) {
            keys_b.entry((n.name.clone(), v)).or_default().push(i)
        }
    }
    let mut pairs = Vec::new();
    let mut used_a = HashSet::new();
    let mut used_b = HashSet::new();
    let uncertain_group = |out: &mut Vec<Change>, detail: &str, left: &[usize], right: &[usize]| {
        let part = xpath_element(&a.children[left[0]]);
        let destination = xpath_element(&b.children[right[0]]);
        change(
            out,
            "uncertain",
            format!("{path}/{part}"),
            None,
            None,
            detail,
            Some(&a.children[left[0]]),
            Some(&b.children[right[0]]),
        );
        let item = out.last_mut().unwrap();
        if path != after_path || part != destination {
            item.after_path = Some(format!("{after_path}/{destination}"));
        }
        item.before_candidates = Some(candidates(a, left));
        item.after_candidates = Some(candidates(b, right));
    };
    for (k, ia) in &keys_a {
        if let Some(ib) = keys_b.get(k) {
            if ia.len() == 1 && ib.len() == 1 {
                pairs.push((ia[0], ib[0]));
                used_a.insert(ia[0]);
                used_b.insert(ib[0]);
            } else {
                uncertain_group(out, "Identifiant en double", ia, ib);
                used_a.extend(ia.iter().copied());
                used_b.extend(ib.iter().copied());
            }
        }
    }
    // A partially specified composite key cannot safely identify a node.
    if manual_keys.len() > 1 {
        let mut incomplete_names = BTreeSet::new();
        for n in a.children.iter().chain(&b.children) {
            if key_value(n).is_none() && manual_keys.iter().any(|k| n.attrs.contains_key(k)) {
                incomplete_names.insert(n.name.clone());
            }
        }
        for name in incomplete_names {
            let left: Vec<usize> = a
                .children
                .iter()
                .enumerate()
                .filter_map(|(i, n)| (n.name == name && !used_a.contains(&i)).then_some(i))
                .collect();
            let right: Vec<usize> = b
                .children
                .iter()
                .enumerate()
                .filter_map(|(i, n)| (n.name == name && !used_b.contains(&i)).then_some(i))
                .collect();
            if !left.is_empty() && !right.is_empty() {
                uncertain_group(out, "Clé composée incomplète", &left, &right);
                used_a.extend(left);
                used_b.extend(right);
            }
        }
    }
    // Match identical unkeyed subtrees first, preserving their relative order.
    // Hashes are only an index; equivalence is always checked before pairing.
    let mut exact: HashMap<u64, VecDeque<usize>> = HashMap::new();
    for (j, node) in b.children.iter().enumerate() {
        if !used_b.contains(&j) && !key_value(node).is_some() {
            exact.entry(node.subtree_hash).or_default().push_back(j);
        }
    }
    // Prefer identical subtrees that are already in the same sibling
    // position. FIFO alone assigns the wrong duplicate to a modified node.
    for (i, node) in a.children.iter().enumerate() {
        if used_a.contains(&i) || key_value(node).is_some() {
            continue;
        }
        let Some(other) = b.children.get(i) else {
            continue;
        };
        if used_b.contains(&i)
            || key_value(other).is_some()
            || node.subtree_hash != other.subtree_hash
            || !equivalent(node, other, ignore_ws)
        {
            continue;
        }
        pairs.push((i, i));
        used_a.insert(i);
        used_b.insert(i);
    }
    for candidates in exact.values_mut() {
        candidates.retain(|index| !used_b.contains(index));
    }
    for (i, node) in a.children.iter().enumerate() {
        if used_a.contains(&i) || key_value(node).is_some() {
            continue;
        }
        if let Some(candidates) = exact.get_mut(&node.subtree_hash) {
            for _ in 0..candidates.len() {
                let j = candidates.pop_front().unwrap();
                if equivalent(node, &b.children[j], ignore_ws) {
                    pairs.push((i, j));
                    used_a.insert(i);
                    used_b.insert(j);
                    break;
                }
                candidates.push_back(j);
            }
        }
    }
    let mut unmatched_by_name: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    for (i, n) in b.children.iter().enumerate() {
        if !used_b.contains(&i) && !key_value(n).is_some() {
            unmatched_by_name.entry(&n.name).or_default().push(i);
        }
    }
    let mut by_name_a: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    for (i, n) in a.children.iter().enumerate() {
        if !used_a.contains(&i) && !key_value(n).is_some() {
            by_name_a.entry(&n.name).or_default().push(i);
        }
    }
    for (name, left) in by_name_a {
        if let Some(right) = unmatched_by_name.get(name) {
            if left.len() == 1 && right.len() == 1 {
                pairs.push((left[0], right[0]));
                used_a.insert(left[0]);
                used_b.insert(right[0]);
            } else {
                uncertain_group(
                    out,
                    "Plusieurs éléments sans identifiant unique",
                    &left,
                    right,
                );
                used_a.extend(left.iter().copied());
                used_b.extend(right.iter().copied());
            }
        }
    }
    pairs.sort_by_key(|p| p.1);
    let old_pairs: HashMap<usize, usize> = pairs
        .iter()
        .enumerate()
        .map(|(pair, (i, _))| (a.children[*i].source_index, pair))
        .collect();
    let new_pairs: HashMap<usize, usize> = pairs
        .iter()
        .enumerate()
        .map(|(pair, (_, j))| (b.children[*j].source_index, pair))
        .collect();
    let (old_keys, old_content) = ordered_content(a, ignore_ws, &old_pairs);
    let (new_keys, new_content) = ordered_content(b, ignore_ws, &new_pairs);
    let content_change = if old_keys != new_keys {
        let index = out.len();
        change(
            out,
            "modified",
            format!("{path}/node()"),
            Some(old_content.join(" | ")),
            Some(new_content.join(" | ")),
            "Texte, commentaire ou ordre du contenu",
            Some(a),
            Some(b),
        );
        if path != after_path {
            out[index].after_path = Some(format!("{after_path}/node()"));
        }
        Some(index)
    } else {
        None
    };
    if let Some(index) = content_change {
        out[index].content_pairs = Some(
            pairs
                .iter()
                .map(|(i, j)| (a.children[*i].source_index, b.children[*j].source_index))
                .collect(),
        );
    }
    // Longest increasing subsequence identifies the siblings whose relative order is unchanged.
    let mut tails: Vec<usize> = Vec::new();
    let mut predecessors = vec![None; pairs.len()];
    for (i, (old, _)) in pairs.iter().enumerate() {
        let pos = tails.partition_point(|&j| pairs[j].0 < *old);
        if pos > 0 {
            predecessors[i] = Some(tails[pos - 1]);
        }
        if pos == tails.len() {
            tails.push(i)
        } else {
            tails[pos] = i
        }
    }
    let mut stationary = HashSet::new();
    let mut cur = tails.last().copied();
    while let Some(i) = cur {
        stationary.insert(i);
        cur = predecessors[i];
    }
    let mut previous_stationary = vec![None; pairs.len()];
    let mut next_stationary = vec![None; pairs.len()];
    let mut last = None;
    for (idx, value) in previous_stationary.iter_mut().enumerate() {
        *value = last;
        if stationary.contains(&idx) {
            last = Some(idx);
        }
    }
    last = None;
    for idx in (0..pairs.len()).rev() {
        next_stationary[idx] = last;
        if stationary.contains(&idx) {
            last = Some(idx);
        }
    }
    for (idx, (i, j)) in pairs.iter().enumerate() {
        let n = &a.children[*i];
        let matched_keys = get_keys(n).filter(|keys| keys.iter().all(|k| n.attrs.contains_key(k)));
        let matched_key = matched_keys.as_ref().map(|keys| keys.join(", "));
        let part = xpath_path_part(n, matched_keys.as_deref());
        let p = format!("{path}/{part}");
        let new_node = &b.children[*j];
        let destination_keys =
            get_keys(new_node).filter(|keys| keys.iter().all(|k| new_node.attrs.contains_key(k)));
        let destination_path = format!(
            "{after_path}/{}",
            xpath_path_part(new_node, destination_keys.as_deref())
        );
        if !stationary.contains(&idx) {
            change(
                out,
                "moved",
                p.clone(),
                Some((i + 1).to_string()),
                Some((j + 1).to_string()),
                "Position parmi les éléments frères",
                Some(n),
                Some(&b.children[*j]),
            );
            let item = out.last_mut().unwrap();
            item.matched_by = matched_key.clone();
            if p != destination_path {
                item.after_path = Some(destination_path.clone());
            }
            item.before_parent_offset = Some(a.offset);
            item.after_parent_offset = Some(b.offset);
            if let Some(previous) = previous_stationary[idx] {
                item.before_previous_offset = Some(a.children[pairs[previous].0].offset);
            }
            if let Some(next) = next_stationary[idx] {
                item.before_next_offset = Some(a.children[pairs[next].0].offset);
            }
        }
        compare_nodes(
            n,
            new_node,
            &p,
            &destination_path,
            key,
            ignore_ws,
            matched_key.as_deref(),
            out,
        );
    }
    for (i, n) in a.children.iter().enumerate() {
        if !used_a.contains(&i) {
            change(
                out,
                "removed",
                format!("{path}/{}[{}]", xpath_element(n), n.same_name_index),
                Some(n.name.clone()),
                None,
                "Élément supprimé ou non associé",
                Some(n),
                None,
            );
            let item = out.last_mut().unwrap();
            item.before_parent_offset = Some(a.offset);
            item.after_parent_offset = Some(b.offset);
        }
    }
    for (i, n) in b.children.iter().enumerate() {
        if !used_b.contains(&i) {
            change(
                out,
                "added",
                format!("{after_path}/{}[{}]", xpath_element(n), n.same_name_index),
                None,
                Some(n.name.clone()),
                "Élément ajouté ou non associé",
                None,
                Some(n),
            );
            let item = out.last_mut().unwrap();
            item.before_parent_offset = Some(a.offset);
            item.after_parent_offset = Some(b.offset);
            let insert_at = pairs.partition_point(|pair| pair.1 < i);
            if insert_at > 0 {
                item.before_previous_offset = Some(a.children[pairs[insert_at - 1].0].offset);
            }
            if insert_at < pairs.len() {
                item.before_next_offset = Some(a.children[pairs[insert_at].0].offset);
            }
        }
    }
}

// Correlate unmatched elements across already-associated parents only when
// their complete identifier is unique in both entire documents.
fn detect_cross_parent_moves(
    a: &Node,
    b: &Node,
    key: &str,
    ignore_ws: bool,
    changes: &mut Vec<Change>,
) {
    type Identity = (String, Vec<String>, Vec<String>);
    let removed: Vec<usize> = changes
        .iter()
        .enumerate()
        .filter_map(|(i, c)| (c.kind == "removed").then_some(i))
        .collect();
    let added: Vec<usize> = changes
        .iter()
        .enumerate()
        .filter_map(|(i, c)| (c.kind == "added").then_some(i))
        .collect();
    if removed.is_empty() || added.is_empty() {
        return;
    }
    let wanted_old: HashSet<usize> = removed
        .iter()
        .filter_map(|&i| changes[i].before_offset)
        .collect();
    let wanted_new: HashSet<usize> = added
        .iter()
        .filter_map(|&i| changes[i].after_offset)
        .collect();
    fn nodes<'a>(n: &'a Node, wanted: &HashSet<usize>, out: &mut HashMap<usize, &'a Node>) {
        if wanted.contains(&n.offset) {
            out.insert(n.offset, n);
        }
        for child in &n.children {
            nodes(child, wanted, out);
        }
    }
    let mut old_nodes = HashMap::new();
    let mut new_nodes = HashMap::new();
    nodes(a, &wanted_old, &mut old_nodes);
    nodes(b, &wanted_new, &mut new_nodes);
    let manual: Vec<String> = key
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let keysets: Vec<Vec<String>> = if manual.is_empty() {
        [
            "id",
            "{http://www.w3.org/XML/1998/namespace}id",
            "uuid",
            "code",
            "key",
        ]
        .iter()
        .map(|name| vec![name.to_string()])
        .collect()
    } else {
        vec![manual]
    };
    fn id(n: &Node, keys: &[String]) -> Option<Identity> {
        let values: Option<Vec<String>> = keys
            .iter()
            .map(|name| n.attrs.get(name).filter(|value| !value.is_empty()).cloned())
            .collect();
        Some((n.name.clone(), keys.to_vec(), values?))
    }
    let mut left: HashMap<Identity, Vec<usize>> = HashMap::new();
    let mut right: HashMap<Identity, Vec<usize>> = HashMap::new();
    for &i in &removed {
        if let Some(n) = changes[i].before_offset.and_then(|o| old_nodes.get(&o)) {
            for keys in &keysets {
                if let Some(k) = id(n, keys) {
                    left.entry(k).or_default().push(i);
                }
            }
        }
    }
    for &i in &added {
        if let Some(n) = changes[i].after_offset.and_then(|o| new_nodes.get(&o)) {
            for keys in &keysets {
                if let Some(k) = id(n, keys) {
                    right.entry(k).or_default().push(i);
                }
            }
        }
    }
    let candidates: BTreeSet<Identity> = left
        .keys()
        .filter(|k| right.contains_key(*k))
        .cloned()
        .collect();
    if candidates.is_empty() {
        return;
    }
    fn count(
        n: &Node,
        keys: &[Vec<String>],
        candidates: &BTreeSet<Identity>,
        counts: &mut HashMap<Identity, usize>,
    ) {
        for set in keys {
            if let Some(k) = id(n, set) {
                if candidates.contains(&k) {
                    *counts.entry(k).or_default() += 1;
                }
            }
        }
        for child in &n.children {
            count(child, keys, candidates, counts);
        }
    }
    let mut old_counts = HashMap::new();
    let mut new_counts = HashMap::new();
    count(a, &keysets, &candidates, &mut old_counts);
    count(b, &keysets, &candidates, &mut new_counts);
    // Index every node sharing an ambiguous global identity once, including
    // nodes already paired within their parent. This explains why a change of
    // parent cannot be associated safely.
    let ambiguous: HashSet<Identity> = candidates
        .iter()
        .filter(|identity| {
            old_counts.get(*identity).copied().unwrap_or(0) > 1
                || new_counts.get(*identity).copied().unwrap_or(0) > 1
        })
        .cloned()
        .collect();
    fn collect_ambiguous(
        n: &Node,
        keys: &[Vec<String>],
        wanted: &HashSet<Identity>,
        out: &mut HashMap<Identity, Vec<Candidate>>,
    ) {
        for set in keys {
            if let Some(identity) = id(n, set) {
                if wanted.contains(&identity) {
                    out.entry(identity).or_default().push(candidate(n));
                }
            }
        }
        for child in &n.children {
            collect_ambiguous(child, keys, wanted, out);
        }
    }
    let mut all_old_candidates = HashMap::new();
    let mut all_new_candidates = HashMap::new();
    if !ambiguous.is_empty() {
        collect_ambiguous(a, &keysets, &ambiguous, &mut all_old_candidates);
        collect_ambiguous(b, &keysets, &ambiguous, &mut all_new_candidates);
    }
    let mut replacements: HashMap<usize, Vec<Change>> = HashMap::new();
    let mut consumed = HashSet::new();
    // Group competing unique identities before consuming any match. A match
    // must be unambiguous in both directions, independently of traversal order.
    if keysets.len() > 1 {
        let mut edges: HashMap<usize, Vec<usize>> = HashMap::new();
        for identity in &candidates {
            if ambiguous.contains(identity) {
                continue;
            }
            let i = left[identity][0];
            let j = right[identity][0];
            if changes[i].before_parent_offset == changes[j].before_parent_offset {
                continue;
            }
            for (from, to) in [(i, j), (j, i)] {
                let targets = edges.entry(from).or_default();
                if !targets.contains(&to) {
                    targets.push(to);
                }
            }
        }
        for &start in &removed {
            let Some(neighbors) = edges.get(&start) else {
                continue;
            };
            if consumed.contains(&start)
                || (neighbors.len() == 1 && edges[&neighbors[0]].len() == 1)
            {
                continue;
            }
            let mut pending = vec![start];
            let (mut before, mut after) = (Vec::new(), Vec::new());
            while let Some(index) = pending.pop() {
                if !consumed.insert(index) {
                    continue;
                }
                if changes[index].kind == "removed" {
                    before.push(index);
                } else {
                    after.push(index);
                }
                pending.extend(edges[&index].iter().copied());
            }
            before.sort_unstable();
            after.sort_unstable();
            let old = |i: usize| old_nodes[&changes[i].before_offset.unwrap()];
            let new = |i: usize| new_nodes[&changes[i].after_offset.unwrap()];
            let destination = after[0];
            let mut group = Vec::new();
            change(
                &mut group,
                "uncertain",
                changes[start].path.clone(),
                None,
                None,
                "Identifiants contradictoires entre parents",
                Some(old(start)),
                Some(new(destination)),
            );
            group[0].after_path = Some(changes[destination].path.clone());
            group[0].before_candidates =
                Some(before.into_iter().map(|i| candidate(old(i))).collect());
            group[0].after_candidates =
                Some(after.into_iter().map(|i| candidate(new(i))).collect());
            consumed.remove(&start);
            replacements.insert(start, group);
        }
    }
    for &old_index in &removed {
        if replacements.contains_key(&old_index) || consumed.contains(&old_index) {
            continue;
        }
        let old = &changes[old_index];
        let Some(old_node) = old.before_offset.and_then(|o| old_nodes.get(&o)).copied() else {
            continue;
        };
        for keys in &keysets {
            let Some(identity) = id(old_node, keys) else {
                continue;
            };
            if old_counts.get(&identity) != Some(&1) || new_counts.get(&identity) != Some(&1) {
                continue;
            }
            let Some(new_index) = right
                .get(&identity)
                .and_then(|v| v.iter().copied().find(|i| !consumed.contains(i)))
            else {
                continue;
            };
            let new = &changes[new_index];
            if old.before_parent_offset == new.before_parent_offset {
                continue;
            }
            let Some(new_node) = new.after_offset.and_then(|o| new_nodes.get(&o)).copied() else {
                continue;
            };
            let mut list = Vec::new();
            change(
                &mut list,
                "moved",
                old.path.clone(),
                Some(old.path.clone()),
                Some(new.path.clone()),
                "Changement de parent",
                Some(old_node),
                Some(new_node),
            );
            let item = list.last_mut().unwrap();
            item.cross_parent = true;
            item.after_path = Some(new.path.clone());
            item.matched_by = Some(keys.join(", "));
            item.before_parent_offset = old.before_parent_offset;
            item.after_parent_offset = new.after_parent_offset;
            item.destination_before_parent_offset = new.before_parent_offset;
            item.source_after_parent_offset = old.after_parent_offset;
            item.before_previous_offset = new.before_previous_offset;
            item.before_next_offset = new.before_next_offset;
            let matched = keys.join(", ");
            compare_nodes(
                old_node,
                new_node,
                &old.path,
                &new.path,
                key,
                ignore_ws,
                Some(&matched),
                &mut list,
            );
            replacements.insert(old_index, list);
            consumed.insert(new_index);
            break;
        }
    }
    // If a shared identifier is not globally unique, retain an explicit
    // ambiguity instead of presenting the candidates as certain add/remove.
    for &old_index in &removed {
        if replacements.contains_key(&old_index) || consumed.contains(&old_index) {
            continue;
        }
        let old = &changes[old_index];
        let Some(old_node) = old.before_offset.and_then(|o| old_nodes.get(&o)).copied() else {
            continue;
        };
        for keys in &keysets {
            let Some(identity) = id(old_node, keys) else {
                continue;
            };
            if !candidates.contains(&identity)
                || (old_counts.get(&identity) == Some(&1) && new_counts.get(&identity) == Some(&1))
            {
                continue;
            }
            let Some(new_index) = right.get(&identity).and_then(|v| {
                v.iter().copied().find(|i| {
                    !consumed.contains(i)
                        && changes[*i].before_parent_offset != old.before_parent_offset
                })
            }) else {
                continue;
            };
            let new = &changes[new_index];
            let Some(new_node) = new.after_offset.and_then(|o| new_nodes.get(&o)).copied() else {
                continue;
            };
            let mut list = Vec::new();
            change(
                &mut list,
                "uncertain",
                old.path.clone(),
                Some(old.path.clone()),
                Some(new.path.clone()),
                "Identifiant non unique entre parents",
                Some(old_node),
                Some(new_node),
            );
            let item = list.last_mut().unwrap();
            item.after_path = Some(new.path.clone());
            item.matched_by = Some(keys.join(", "));
            item.before_candidates = all_old_candidates.remove(&identity);
            item.after_candidates = all_new_candidates.remove(&identity);
            // All unmatched nodes sharing this identity belong to the same
            // unresolved group. Keep any previously established unique match.
            if let Some(indices) = left.get(&identity) {
                for &i in indices {
                    if i != old_index && !replacements.contains_key(&i) {
                        consumed.insert(i);
                    }
                }
            }
            if let Some(indices) = right.get(&identity) {
                for &i in indices {
                    consumed.insert(i);
                }
            }
            replacements.insert(old_index, list);
            break;
        }
    }
    if replacements.is_empty() {
        return;
    }
    let previous = std::mem::take(changes);
    for (index, item) in previous.into_iter().enumerate() {
        if consumed.contains(&index) {
            continue;
        }
        if let Some(mut list) = replacements.remove(&index) {
            changes.append(&mut list)
        } else {
            changes.push(item)
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Exclusions {
    ignore_comments: bool,
    ignore_attributes: Vec<String>,
    ignore_elements: Vec<String>,
    before_targets: Vec<XPathTarget>,
    after_targets: Vec<XPathTarget>,
}
#[derive(Debug, Deserialize)]
struct XPathTarget {
    path: Vec<usize>,
    attribute: Option<String>,
}

#[derive(Default)]
struct TargetIndex {
    elements: HashSet<Vec<usize>>,
    attributes: HashMap<Vec<usize>, HashSet<String>>,
}
impl TargetIndex {
    fn new(targets: &[XPathTarget]) -> Self {
        let mut result = Self::default();
        for target in targets {
            if let Some(attribute) = &target.attribute {
                result
                    .attributes
                    .entry(target.path.clone())
                    .or_default()
                    .insert(attribute.clone());
            } else {
                result.elements.insert(target.path.clone());
            }
        }
        result
    }
}
fn apply_exclusions(
    node: &mut Node,
    options: &Exclusions,
    index: &TargetIndex,
    path: &mut Vec<usize>,
    ignore_ws: bool,
) {
    node.attrs.retain(|name, _| {
        !options.ignore_attributes.contains(name)
            && !index
                .attributes
                .get(path.as_slice())
                .is_some_and(|attrs| attrs.contains(name))
    });
    let children = std::mem::take(&mut node.children);
    let mut iter = children.into_iter();
    let mut content = Vec::new();
    let mut child_index = 0;
    let mut excluded_names = HashSet::new();
    for item in std::mem::take(&mut node.content) {
        match item {
            Content::Child => {
                let mut child = iter.next().expect("Un marqueur par élément enfant");
                path.push(child_index);
                child_index += 1;
                if !options.ignore_elements.contains(&child.name)
                    && !index.elements.contains(path.as_slice())
                {
                    apply_exclusions(&mut child, options, index, path, ignore_ws);
                    node.children.push(child);
                    content.push(Content::Child);
                } else {
                    excluded_names.insert(child.name);
                }
                path.pop();
            }
            Content::Comment(_) if options.ignore_comments => {}
            Content::Text(value) => append_text(&mut content, &value),
            other => content.push(other),
        }
    }
    if !excluded_names.is_empty() {
        // Excluding the last child must not turn indentation into leaf text.
        if node.children.is_empty()
            && ignore_ws
            && !node.preserve_space
            && !content
                .iter()
                .any(|c| matches!(c,Content::Text(t) if !xml_whitespace_only(t)))
        {
            content.retain(|c| !matches!(c, Content::Text(_)));
        }
        for child in &mut node.children {
            child.has_excluded_namesake = excluded_names.contains(&child.name);
        }
    }
    node.content = content;
}
#[wasm_bindgen]
pub fn compare_xml(
    before: &str,
    after: &str,
    key: &str,
    ignore_whitespace: bool,
    exclusions_json: &str,
) -> Result<String, JsValue> {
    let options: Exclusions = serde_json::from_str(exclusions_json)
        .map_err(|e| JsValue::from_str(&format!("Options invalides : {e}")))?;
    compare_with_options(before, after, key, ignore_whitespace, &options)
        .map_err(|e| JsValue::from_str(&e))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct XmlCheck {
    has_doctype: bool,
    dtd_incomplete: bool,
}

fn check_document(text: &str) -> Result<XmlCheck, String> {
    let document = parse(text)?;
    Ok(XmlCheck {
        has_doctype: document.doctype.is_some(),
        dtd_incomplete: document.dtd_incomplete,
    })
}

#[wasm_bindgen]
pub fn check_xml(text: &str) -> Result<String, JsValue> {
    let checked = check_document(text).map_err(|error| JsValue::from_str(&error))?;
    serde_json::to_string(&checked).map_err(|error| JsValue::from_str(&error.to_string()))
}
#[cfg(test)]
fn compare(
    before: &str,
    after: &str,
    key: &str,
    ignore_whitespace: bool,
) -> Result<String, String> {
    compare_with_options(
        before,
        after,
        key,
        ignore_whitespace,
        &Exclusions::default(),
    )
}
fn compare_with_options(
    before: &str,
    after: &str,
    key: &str,
    ignore_whitespace: bool,
    options: &Exclusions,
) -> Result<String, String> {
    let keys: Vec<&str> = key
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if keys.iter().collect::<HashSet<_>>().len() != keys.len() {
        return Err("La clé contient plusieurs fois le même attribut.".into());
    }
    if keys.iter().any(|key| {
        options.ignore_attributes.iter().any(|name| name == key)
            || options
                .before_targets
                .iter()
                .chain(&options.after_targets)
                .any(|t| t.attribute.as_deref() == Some(*key))
    }) {
        return Err("L’attribut d’identification est exclu de la comparaison.".into());
    }
    let mut old_doc = parse(before).map_err(|e| format!("Fichier de départ : {e}"))?;
    let mut new_doc = parse(after).map_err(|e| format!("Nouveau fichier : {e}"))?;
    if options.ignore_comments {
        old_doc
            .prologue
            .retain(|entry| !matches!(entry.content, Content::Comment(_)));
        old_doc
            .epilogue
            .retain(|entry| !matches!(entry.content, Content::Comment(_)));
        new_doc
            .prologue
            .retain(|entry| !matches!(entry.content, Content::Comment(_)));
        new_doc
            .epilogue
            .retain(|entry| !matches!(entry.content, Content::Comment(_)));
    }
    let a = &mut old_doc.root;
    let b = &mut new_doc.root;
    if options.ignore_elements.contains(&a.name)
        || options.ignore_elements.contains(&b.name)
        || options
            .before_targets
            .iter()
            .chain(&options.after_targets)
            .any(|t| t.path.is_empty() && t.attribute.is_none())
    {
        return Err("L’élément racine ne peut pas être exclu.".into());
    }
    if options.ignore_comments
        || !options.ignore_attributes.is_empty()
        || !options.ignore_elements.is_empty()
        || !options.before_targets.is_empty()
        || !options.after_targets.is_empty()
    {
        apply_exclusions(
            a,
            options,
            &TargetIndex::new(&options.before_targets),
            &mut Vec::new(),
            ignore_whitespace,
        );
        apply_exclusions(
            b,
            options,
            &TargetIndex::new(&options.after_targets),
            &mut Vec::new(),
            ignore_whitespace,
        );
    }
    index_fingerprints(a, ignore_whitespace);
    index_fingerprints(b, ignore_whitespace);
    let mut changes = Vec::new();
    fn compare_outside(
        old: &[Outside],
        new: &[Outside],
        path: &str,
        dtd: Option<(usize, usize)>,
        out: &mut Vec<Change>,
    ) {
        // Only use a shared DOCTYPE as a landmark. Adding one is already a change.
        let (left, right) = dtd.unwrap_or((usize::MAX, usize::MAX));
        let different = (0..old.len().max(new.len())).find(|&i| {
            old.get(i).map(|x| (&x.content, x.offset < left))
                != new.get(i).map(|x| (&x.content, x.offset < right))
        });
        let Some(different) = different else { return };
        let describe = |items: &[Outside], boundary: usize| {
            if items.is_empty() {
                return None;
            }
            let mut parts: Vec<_> = items.iter().map(|x| readable_content(&x.content)).collect();
            if dtd.is_some() {
                parts.insert(
                    items.partition_point(|x| x.offset < boundary),
                    "DOCTYPE".into(),
                );
            }
            Some(parts.join(" | "))
        };
        let before = describe(old, left);
        let after = describe(new, right);
        change(
            out,
            "modified",
            path.to_string(),
            before,
            after,
            "Commentaire ou instruction hors de la racine",
            None,
            None,
        );
        let item = out.last_mut().unwrap();
        item.before_line = old.get(different).map(|x| x.line);
        item.after_line = new.get(different).map(|x| x.line);
        item.before_offset = old.get(different).map(|x| x.offset);
        item.after_offset = new.get(different).map(|x| x.offset);
    }
    let old_type = old_doc.doctype.as_ref();
    let new_type = new_doc.doctype.as_ref();
    if old_type.map(|v| &v.content) != new_type.map(|v| &v.content) {
        change(
            &mut changes,
            "modified",
            "/doctype()".into(),
            old_type.map(|v| readable_content(&v.content)),
            new_type.map(|v| readable_content(&v.content)),
            "Déclaration DOCTYPE",
            None,
            None,
        );
        let item = changes.last_mut().unwrap();
        item.before_line = old_type.map(|v| v.line);
        item.after_line = new_type.map(|v| v.line);
        item.before_offset = old_type.map(|v| v.offset);
        item.after_offset = new_type.map(|v| v.offset);
    }
    if old_doc.dtd_incomplete || new_doc.dtd_incomplete {
        change(
            &mut changes,
            "uncertain",
            "/doctype()".into(),
            None,
            None,
            "DTD externe, entités paramètres ou attributs par défaut non évalués",
            None,
            None,
        );
        let item = changes.last_mut().unwrap();
        item.before_line = old_type.map(|v| v.line);
        item.after_line = new_type.map(|v| v.line);
        item.before_offset = old_type.map(|v| v.offset);
        item.after_offset = new_type.map(|v| v.offset);
    }
    let boundary = old_type.zip(new_type).map(|(a, b)| (a.offset, b.offset));
    compare_outside(
        &old_doc.prologue,
        &new_doc.prologue,
        "/prologue()/node()",
        boundary,
        &mut changes,
    );
    compare_nodes(
        &old_doc.root,
        &new_doc.root,
        &format!("/{}", xpath_element(&old_doc.root)),
        &format!("/{}", xpath_element(&new_doc.root)),
        key,
        ignore_whitespace,
        None,
        &mut changes,
    );
    compare_outside(
        &old_doc.epilogue,
        &new_doc.epilogue,
        "/épilogue()/node()",
        None,
        &mut changes,
    );
    detect_cross_parent_moves(
        &old_doc.root,
        &new_doc.root,
        key,
        ignore_whitespace,
        &mut changes,
    );
    changes.sort_by(|left, right| {
        let left_offset = left
            .before_offset
            .or(left.after_offset)
            .unwrap_or(usize::MAX);
        let right_offset = right
            .before_offset
            .or(right.after_offset)
            .unwrap_or(usize::MAX);
        left_offset
            .cmp(&right_offset)
            .then_with(|| left.path.cmp(&right.path))
            .then_with(|| left.after_path.cmp(&right.after_path))
            .then_with(|| left.kind.cmp(&right.kind))
            .then_with(|| left.detail.cmp(&right.detail))
    });
    fn context(source: &str, offset: usize) -> String {
        let mut lower = offset.saturating_sub(120);
        while !source.is_char_boundary(lower) {
            lower += 1;
        }
        let mut upper = (offset + 480).min(source.len());
        while !source.is_char_boundary(upper) {
            upper -= 1;
        }
        let before = &source[lower..offset];
        let after = &source[offset..upper];
        let start = before.rfind(['\r', '\n']).map_or(lower, |i| lower + i + 1);
        let end = after.find(['\r', '\n']).map_or(upper, |i| offset + i);
        let prefix = if start == lower && lower > 0 && !source[..lower].ends_with(['\r', '\n']) {
            "…"
        } else {
            ""
        };
        let suffix =
            if end == upper && upper < source.len() && !source[upper..].starts_with(['\r', '\n']) {
                "…"
            } else {
                ""
            };
        format!("{prefix}{}{suffix}", &source[start..end])
    }
    fn gather_positions(
        node: &Node,
        path: &mut Vec<usize>,
        wanted: &HashSet<usize>,
        out: &mut HashMap<usize, Vec<usize>>,
    ) {
        if wanted.contains(&node.offset) {
            out.insert(node.offset, path.clone());
        }
        for child in &node.children {
            path.push(child.source_index);
            gather_positions(child, path, wanted, out);
            path.pop();
        }
    }
    let old_offsets: HashSet<usize> = changes
        .iter()
        .flat_map(|c| {
            [
                c.before_offset,
                c.before_parent_offset,
                c.before_previous_offset,
                c.before_next_offset,
                c.destination_before_parent_offset,
            ]
        })
        .flatten()
        .collect();
    let new_offsets: HashSet<usize> = changes
        .iter()
        .flat_map(|c| {
            [
                c.after_offset,
                c.after_parent_offset,
                c.source_after_parent_offset,
            ]
        })
        .flatten()
        .collect();
    let mut old_positions = HashMap::new();
    let mut new_positions = HashMap::new();
    gather_positions(
        &old_doc.root,
        &mut Vec::new(),
        &old_offsets,
        &mut old_positions,
    );
    gather_positions(
        &new_doc.root,
        &mut Vec::new(),
        &new_offsets,
        &mut new_positions,
    );
    for change in &mut changes {
        change.before_position = change
            .before_offset
            .and_then(|i| old_positions.get(&i).cloned());
        change.after_position = change
            .after_offset
            .and_then(|i| new_positions.get(&i).cloned());
        change.before_parent_position = change
            .before_parent_offset
            .and_then(|i| old_positions.get(&i).cloned());
        change.after_parent_position = change
            .after_parent_offset
            .and_then(|i| new_positions.get(&i).cloned());
        change.before_previous_position = change
            .before_previous_offset
            .and_then(|i| old_positions.get(&i).cloned());
        change.before_next_position = change
            .before_next_offset
            .and_then(|i| old_positions.get(&i).cloned());
        change.destination_before_parent_position = change
            .destination_before_parent_offset
            .and_then(|i| old_positions.get(&i).cloned());
        change.source_after_parent_position = change
            .source_after_parent_offset
            .and_then(|i| new_positions.get(&i).cloned());
        change.before_context = change.before_offset.map(|i| context(before, i));
        change.after_context = change.after_offset.map(|i| context(after, i));
    }
    serde_json::to_string(&changes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    #[test]
    fn xsi_type_uses_the_bound_uri() {
        let xml = |prefix: &str, uri: &str| {
            format!("<r xmlns:i='http://www.w3.org/2001/XMLSchema-instance' xmlns:{prefix}='{uri}' i:type='{prefix}:T'/>")
        };
        let a = xml("p", "urn:a");
        assert_eq!(changes(&a, &xml("p", "urn:b")).len(), 1);
        assert!(changes(&a, &xml("q", "urn:a")).is_empty());
    }
    #[test]
    fn paths_handle_default_namespace_reset() {
        let a = "<r xmlns='urn:u'><x xmlns='' a='1'/><x a='2'/></r>";
        let b = a.replace("a='1'", "a='3'");
        assert_eq!(changes(a, &b)[0]["path"], "/Q{urn:u}r/Q{}x[1]/@a");
        assert_eq!(
            changes(a, "<r xmlns='urn:u'><x a='2'/></r>")[0]["path"],
            "/Q{urn:u}r/Q{}x[1]"
        );
    }
    #[test]
    fn keys_fit_one_line_xpath_inputs() {
        let literal = xpath_literal("a'\"\r\n\tb");
        assert!(!literal.contains(['\r', '\n', '\t']));
        assert_ne!(xpath_literal("\r"), xpath_literal("\n"));
    }
    #[test]
    fn empty_replacements_do_not_create_nodes() {
        let dtd = "<!DOCTYPE r [<!ENTITY x ''>]>";
        for body in ["&x;", "<![CDATA[]]>"] {
            for ignore in [false, true] {
                assert_eq!(
                    compare(
                        &format!("{dtd}<r>{body}</r>"),
                        &format!("{dtd}<r/>"),
                        "",
                        ignore
                    )
                    .unwrap(),
                    "[]"
                );
            }
        }
        assert_eq!(changes("<r> </r>", "<r/>").len(), 1);
    }
    #[test]
    fn prologue_order_respects_doctype_and_exclusions() {
        let a = "<!--x--><!DOCTYPE r><r/>";
        let b = "<!DOCTYPE r><!--x--><r/>";
        for (from, to) in [(a, b), (b, a)] {
            assert_eq!(changes(from, to).len(), 1);
            let options = Exclusions {
                ignore_comments: true,
                ..Exclusions::default()
            };
            assert_eq!(
                compare_with_options(from, to, "", true, &options).unwrap(),
                "[]"
            );
        }
        assert_eq!(changes(a, "<!--x--><r/>").len(), 1);
    }
    #[test]
    fn dtd_eol_normalization_keeps_raw_offsets() {
        let a = "<!DOCTYPE r [\n<!ENTITY x 'a'>\n]><r>&x;</r>";
        for eol in ["\r", "\r\n"] {
            let b = a.replace('\n', eol);
            assert!(changes(a, &b).is_empty());
            let c = changes(a, &b.replace("&x;", "b"));
            assert_eq!(c.len(), 1);
            assert_eq!(c[0]["after_offset"], b.find("<r>").unwrap());
            assert_eq!(c[0]["after_line"], 3);
        }
        assert_eq!(changes(a, &a.replace("'a'", "'b'")).len(), 2);
    }
    #[test]
    fn conflicts_between_unique_keys_are_symmetric() {
        let a = "<r><p><x id='a' code='S'/></p><q><x id='b' code='T'/></q><z/></r>";
        let b = "<r><p/><q/><z><x id='b' code='S'/></z></r>";
        for (from, to, l, r) in [(a, b, 2, 1), (b, a, 1, 2)] {
            let c: Vec<serde_json::Value> =
                serde_json::from_str(&compare(from, to, "", true).unwrap()).unwrap();
            assert_eq!(c.len(), 1);
            assert_eq!(c[0]["kind"], "uncertain");
            assert_eq!(c[0]["before_candidates"].as_array().unwrap().len(), l);
            assert_eq!(c[0]["after_candidates"].as_array().unwrap().len(), r);
            for key in ["id", "code"] {
                let c: Vec<serde_json::Value> =
                    serde_json::from_str(&compare(from, to, key, true).unwrap()).unwrap();
                assert_eq!(
                    c.iter()
                        .filter(|v| v["kind"] == "moved" && v["matched_by"] == key)
                        .count(),
                    1
                );
            }
        }
        let c = b.replace("code='S'", "code='T'");
        let result = compare(a, &c, "", true).unwrap();
        assert!(result.contains("moved") && !result.contains("uncertain"));
    }
    #[test]
    fn exclude_indentation_without_erasing_leaf_text() {
        let opts = Exclusions {
            ignore_elements: vec!["audit".into()],
            ..Exclusions::default()
        };
        let check =
            |a: &str, b: &str, ignore| compare_with_options(a, b, "", ignore, &opts).unwrap();
        assert_eq!(check("<r>\n <audit/>\n</r>", "<r/>", true), "[]");
        assert_ne!(check("<r> <audit/></r>", "<r/>", false), "[]");
        assert_ne!(
            check(
                "<r xml:space='preserve'> <audit/></r>",
                "<r xml:space='preserve'/>",
                true
            ),
            "[]"
        );
        assert_ne!(check("<r> </r>", "<r/>", true), "[]");
        assert_eq!(check("<r> a<audit/> b</r>", "<r> a b</r>", true), "[]");
        assert_ne!(check("<r>&#160;<audit/></r>", "<r/>", true), "[]");
    }
    #[test]
    fn xml_target_is_reserved() {
        for xml in [
            "<?xml?><r/>",
            "<r><?xml?></r>",
            "<r/><?XML data?>",
            "<?xMl x?><r/>",
        ] {
            assert!(parse(xml).is_err(), "{xml}");
        }
        assert!(parse("<?xml version='1.0'?><?xml-stylesheet x?><r/>").is_ok());
    }
    #[test]
    fn pi_separator_is_not_part_of_data() {
        assert!(changes(
            "<?job  x?><r><?task\t  y?></r>",
            "<?job x?><r><?task y?></r>"
        )
        .is_empty());
        assert!(changes("<r><?job?></r>", "<r><?job  ?></r>").is_empty());
        for v in ["a b", "a  b ", "a\u{a0}b"] {
            assert_eq!(
                changes("<r><?job a  b?></r>", &format!("<r><?job {v}?></r>")).len(),
                1
            );
        }
    }
    #[test]
    fn moved_and_modified() {
        let a = r#"<catalogue><produit id="A" prix="10"/><produit id="B" prix="20"/><produit id="C" prix="30"/></catalogue>"#;
        let b = r#"<catalogue><produit id="B" prix="20"/><produit id="C" prix="30"/><produit id="A" prix="12"/></catalogue>"#;
        let result = compare(a, b, "id", true).unwrap();
        let data: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(data.as_array().unwrap().len(), 2);
        assert!(result.contains("moved") && result.contains("modified"));
    }
    fn changes(a: &str, b: &str) -> Vec<serde_json::Value> {
        serde_json::from_str(&compare(a, b, "id", true).unwrap()).unwrap()
    }
    #[test]
    fn regression_content_comment_reordering() {
        assert_eq!(
            changes("<r><!--note--><a/></r>", "<r><a/><!--note--></r>").len(),
            1
        );
    }
    #[test]
    fn regression_content_instruction_reordering() {
        assert_eq!(
            changes("<r><?job ok?><a/></r>", "<r><a/><?job ok?></r>").len(),
            1
        );
    }
    #[test]
    fn regression_content_nonbreaking_space() {
        assert_eq!(changes("<r><a/>&#160;<b/></r>", "<r><a/><b/></r>").len(), 1);
    }
    #[test]
    fn regression_content_changed_root_keeps_inner_changes() {
        let result = changes("<a x='1'><v>1</v></a>", "<b x='2'><v>2</v></b>");
        assert_eq!(result.len(), 3);
        assert!(result
            .iter()
            .any(|change| change["detail"] == "Nom de l’élément"));
        assert!(result.iter().any(|change| change["path"]
            .as_str()
            .is_some_and(|path| path.ends_with("/@x"))));
        assert!(result.iter().any(|change| change["before"] == "1"));
        assert!(!result.iter().any(|change| change["before"]
            .as_str()
            .is_some_and(|value| value.contains("Text("))));
    }
    #[test]
    fn identical_unkeyed_siblings_keep_their_positions() {
        for (old, new, path, before, after) in [
            (
                "<r><b/><b/></r>",
                "<r><b x='1'/><b/></r>",
                "/r/b[1]/@x",
                Value::Null,
                Value::String("1".into()),
            ),
            (
                "<r><i>1</i><i>1</i><i>1</i></r>",
                "<r><i>2</i><i>1</i><i>1</i></r>",
                "/r/i[1]/node()",
                Value::String("1".into()),
                Value::String("2".into()),
            ),
        ] {
            let result = changes(old, new);
            assert_eq!(result.len(), 1, "{old} -> {new}: {result:?}");
            assert_eq!(result[0]["kind"], "modified");
            assert_eq!(result[0]["path"], path);
            assert_eq!(result[0]["before"], before);
            assert_eq!(result[0]["after"], after);
        }
    }
    #[test]
    fn changes_are_deterministic_and_in_document_order() {
        let old = "<r>\n<a>1</a>\n<b id='x'/><b id='x'/>\n<z>1</z>\n</r>";
        let new = "<r>\n<a>2</a>\n<b id='x'/><b id='x'/>\n<z>2</z>\n</r>";
        let expected = compare(old, new, "id", true).unwrap();
        for _ in 0..20 {
            assert_eq!(compare(old, new, "id", true).unwrap(), expected);
        }
        let result: Vec<Value> = serde_json::from_str(&expected).unwrap();
        assert_eq!(result[0]["path"], "/r/a[1]/node()");
        assert_eq!(result[1]["path"], "/r/b");
        assert_eq!(result[2]["path"], "/r/z[1]/node()");
    }
    #[test]
    fn displayed_content_uses_readable_xml_forms() {
        let text = changes("<r>1</r>", "<r>2</r>");
        assert_eq!(text[0]["before"], "1");
        assert_eq!(text[0]["after"], "2");
        let comment = changes("<!--a--><r/>", "<!--b--><r/>");
        assert_eq!(comment[0]["before"], "<!--a-->");
        assert_eq!(comment[0]["after"], "<!--b-->");
        let instruction = changes("<?a x?><r/>", "<?b y?><r/>");
        assert_eq!(instruction[0]["before"], "<?a x?>");
        assert_eq!(instruction[0]["after"], "<?b y?>");
        let dtd = changes(
            "<!DOCTYPE r [<!ENTITY x '1'>]><r/>",
            "<!DOCTYPE r [<!ENTITY x '2'>]><r/>",
        );
        assert_eq!(dtd[0]["before"], "<!DOCTYPE r [<!ENTITY x '1'>]>");
        assert_eq!(dtd[0]["path"], "/doctype()");
    }
    #[test]
    fn checking_xml_reports_doctype_state() {
        let plain = check_document("<r/>").unwrap();
        assert!(!plain.has_doctype);
        assert!(!plain.dtd_incomplete);
        let external = check_document("<!DOCTYPE r SYSTEM 'urn:x'><r/>").unwrap();
        assert!(external.has_doctype);
        assert!(external.dtd_incomplete);
        assert!(check_document("<r>").is_err());
    }
    #[test]
    fn element_paths_count_same_name_siblings() {
        let result = changes("<r><a/><b v='1'/></r>", "<r><a/><b v='2'/></r>");
        assert_eq!(result.len(), 1);
        assert_eq!(result[0]["path"], "/r/b[1]/@v");
    }
    #[test]
    fn namespaces_use_uri_not_prefix() {
        assert!(changes(
            "<a:r xmlns:a='urn:test' a:id='x'/>",
            "<b:r xmlns:b='urn:test' b:id='x'/>"
        )
        .is_empty());
        assert!(!changes("<a:r xmlns:a='urn:a'/>", "<a:r xmlns:a='urn:b'/>").is_empty());
        assert!(compare("<x:a/>", "<x:a/>", "id", true).is_err());
    }
    #[test]
    fn mixed_text_order_and_comments_are_compared() {
        assert!(!changes("<r>ab<x/>cd</r>", "<r>a<x/>bcd</r>").is_empty());
        assert!(!changes("<r><!--ancien--></r>", "<r><!--nouveau--></r>").is_empty());
        assert!(changes("<r><![CDATA[texte]]></r>", "<r>texte</r>").is_empty());
    }
    #[test]
    fn preserved_spaces_in_unchanged_slots_do_not_duplicate_a_move() {
        let a = "<r xml:space='preserve'> <x id='a'/> <x id='b'/> </r>";
        let b = "<r xml:space='preserve'> <x id='b'/> <x id='a'/> </r>";
        let c = changes(a, b);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "moved");
        let d = "<r xml:space='preserve'> <x id='b'/>  <x id='a'/> </r>";
        assert_eq!(changes(a, d).len(), 2);
    }
    #[test]
    fn whitespace_position_when_indentation_matters() {
        let a = "<r> <x/></r>";
        let b = "<r><x/> </r>";
        assert!(changes(a, b).is_empty());
        for (old, new) in [(a, b), (b, a)] {
            assert_ne!(compare(old, new, "", false).unwrap(), "[]");
        }
        let a = "<r xml:space='preserve'><p> <x/></p></r>";
        let b = "<r xml:space='preserve'><p><x/> </p></r>";
        assert_eq!(changes(a, b)[0]["path"], "/r/p[1]/node()");
        assert_eq!(changes(b, a).len(), 1);
    }
    #[test]
    fn attribute_literals_are_normalized_before_character_references() {
        for literal in ["\t", "\r", "\n", "\r\n"] {
            let a = format!("<r v='x{literal}y'/>");
            assert!(changes(&a, "<r v='x y'/>").is_empty());
            for reference in ["&#9;", "&#xA;", "&#13;"] {
                let b = format!("<r v='x{reference}y'/>");
                assert_eq!(changes(&a, &b)[0]["before"], "x y");
            }
        }
        let doc = "<!DOCTYPE r [<!ENTITY x 'a\tb'>]><r v='&x;'/>";
        assert_eq!(parse(doc).unwrap().root.attrs["v"], "a b");
    }
    #[test]
    fn literal_line_endings_and_references_remain_distinct() {
        assert!(changes("<r>x\r\ny</r>", "<r>x\ny</r>").is_empty());
        assert_eq!(changes("<r>x\ry</r>", "<r>x&#13;y</r>").len(), 1);
        assert!(changes("<r><![CDATA[x\ry]]></r>", "<r>x\ny</r>").is_empty());
    }
    #[test]
    fn indentation_and_space_preserve() {
        assert!(changes("<r><x/></r>", "<r>\n  <x/>\n</r>").is_empty());
        assert!(!changes(
            "<r xml:space='preserve'><x/></r>",
            "<r xml:space='preserve'> <x/></r>"
        )
        .is_empty());
        assert!(!changes("<r> </r>", "<r></r>").is_empty());
    }
    #[test]
    fn identical_repeated_unkeyed_nodes_are_equal() {
        assert!(changes("<r><x/><x/></r>", "<r><x/><x/></r>").is_empty());
    }
    #[test]
    fn addition_does_not_add_spurious_content_change() {
        let c = changes("<r><x id='a'/></r>", "<r><x id='a'/><x id='b'/></r>");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "added");
    }
    #[test]
    #[ignore = "Mesure locale sur deux documents de 10 Mo"]
    fn benchmark_ten_megabyte_catalogues() {
        let mut a = String::from("<catalogue>\n");
        let mut b = a.clone();
        let mut count = 0usize;
        while a.len() + 150 < 10_000_000 {
            let item = format!("<produit id='{count:07}' prix='00000010' nom='Article de catalogue représentatif'/>\n");
            let changed = if count % 100 == 0 {
                item.replace("00000010", "00000011")
            } else {
                item.clone()
            };
            a.push_str(&item);
            b.push_str(&changed);
            count += 1;
        }
        let padding = 10_000_000 - a.len() - "</catalogue>".len();
        a.push_str(&" ".repeat(padding));
        b.push_str(&" ".repeat(padding));
        a.push_str("</catalogue>");
        b.push_str("</catalogue>");
        assert_eq!(a.len(), 10_000_000);
        assert_eq!(b.len(), 10_000_000);
        let start = std::time::Instant::now();
        let result = compare(&a, &b, "id", true).unwrap();
        let elapsed = start.elapsed();
        let result: Vec<serde_json::Value> = serde_json::from_str(&result).unwrap();
        assert_eq!(result.len(), count.div_ceil(100));
        assert!(result.iter().all(|c| c["kind"] == "modified"));
        eprintln!(
            "{} éléments, {} changements, durée native {:?}",
            count,
            result.len(),
            elapsed
        );
    }
    #[test]
    fn unkeyed_identical_nodes_are_matched_when_parent_changes() {
        let c = changes("<r><x/><x/></r>", "<r>\n <x/>\n <x/>\n <y/>\n</r>");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "added");
    }
    #[test]
    fn duplicate_ids_are_uncertain_without_invented_edits() {
        let c = changes(
            "<r><x id='a' v='1'/><x id='a' v='2'/></r>",
            "<r><x id='a' v='3'/><x id='a' v='4'/></r>",
        );
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
    }
    #[test]
    fn cross_parent_ambiguity_lists_global_identity_candidates() {
        let a = "<r><s id='a'><p id='p'/></s><s id='b'/><s id='c'><p id='p'/></s></r>";
        let b = "<r><s id='a'/><s id='b'><p id='p'/></s><s id='c'><p id='p'/></s></r>";
        let c = changes(a, b);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
        assert_eq!(c[0]["before_candidates"].as_array().unwrap().len(), 2);
        assert_eq!(c[0]["after_candidates"].as_array().unwrap().len(), 2);
        assert!(c[0]["before_candidates"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v["preview"].as_str().unwrap().contains("id=\"p\"")));
    }
    #[test]
    fn cross_parent_duplicate_moves_form_one_unresolved_group() {
        let a="<r><s id='a'><p id='p' v='1'/></s><s id='b'><p id='p' v='2'/></s><s id='c'/><s id='d'/></r>";
        let b="<r><s id='a'/><s id='b'/><s id='c'><p id='p' v='3'/></s><s id='d'><p id='p' v='4'/></s></r>";
        let c = changes(a, b);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
        assert_eq!(c[0]["before_candidates"].as_array().unwrap().len(), 2);
        assert_eq!(c[0]["after_candidates"].as_array().unwrap().len(), 2);
    }
    #[test]
    fn cross_parent_ambiguity_preserves_unique_moves_and_modifications() {
        let a =
            "<r><s id='a'><p id='p' v='1'/><p id='p' v='2'/><p id='u' v='1'/></s><s id='b'/></r>";
        let b =
            "<r><s id='a'/><s id='b'><p id='p' v='3'/><p id='p' v='4'/><p id='u' v='2'/></s></r>";
        let c = changes(a, b);
        assert_eq!(c.iter().filter(|v| v["kind"] == "uncertain").count(), 1);
        assert_eq!(c.iter().filter(|v| v["kind"] == "moved").count(), 1);
        assert_eq!(c.iter().filter(|v| v["kind"] == "modified").count(), 1);
        assert!(c
            .iter()
            .all(|v| v["kind"] != "added" && v["kind"] != "removed"));
    }
    #[test]
    fn uncertain_group_includes_all_candidates_without_matching_them() {
        let c = changes(
            "<r>\n<x id='a' v='1'/>\n<x id='a' v='2'/>\n</r>",
            "<r>\n<x id='a' v='3'/>\n<x id='a' v='4'/>\n</r>",
        );
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
        let before = c[0]["before_candidates"].as_array().unwrap();
        let after = c[0]["after_candidates"].as_array().unwrap();
        assert_eq!(before.len(), 2);
        assert_eq!(after.len(), 2);
        assert_eq!(before[0]["line"], 2);
        assert_eq!(before[1]["line"], 3);
        assert_eq!(before[1]["sibling_position"], 2);
        assert!(before[1]["preview"].as_str().unwrap().contains("v=\"2\""));
        assert!(after[0]["preview"].as_str().unwrap().contains("v=\"3\""));
    }
    #[test]
    fn changed_unkeyed_duplicates_remain_uncertain() {
        let c = changes(
            "<r><x>1</x><x>2</x><x>3</x></r>",
            "<r><x>1</x><x>4</x><x>5</x></r>",
        );
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
    }
    #[test]
    fn detects_code_key_and_reports_it() {
        let c: Vec<serde_json::Value> = serde_json::from_str(
            &compare(
                "<r><x code='a' v='1'/><x code='b'/><x code='c'/></r>",
                "<r><x code='b'/><x code='c'/><x code='a' v='2'/></r>",
                "",
                true,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(c.len(), 2);
        assert!(c.iter().all(|v| v["matched_by"] == "code"));
        assert!(c
            .iter()
            .all(|v| v["path"].as_str().unwrap().contains("@code='a'")));
    }
    #[test]
    fn automatic_key_rejects_duplicate_values() {
        let c: Vec<serde_json::Value> = serde_json::from_str(
            &compare(
                "<r><x code='a' v='1'/><x code='a' v='2'/></r>",
                "<r><x code='a' v='3'/><x code='a' v='4'/></r>",
                "",
                true,
            )
            .unwrap(),
        )
        .unwrap();
        assert!(c.iter().any(|v| v["kind"] == "uncertain"));
        assert!(!c.iter().any(|v| v["kind"] == "moved"));
    }
    #[test]
    fn exclusions_skip_only_requested_changes() {
        let options = Exclusions {
            ignore_comments: true,
            ignore_attributes: vec!["updated".into()],
            ignore_elements: vec!["audit".into()],
            ..Exclusions::default()
        };
        let a = "<r><x id='a' updated='1' price='10'/><!--a--><audit><hidden/></audit></r>";
        let b = "<r><x id='a' updated='2' price='20'/><!--b--><audit>changed</audit></r>";
        let raw = compare_with_options(a, b, "id", true, &options).unwrap();
        let changes: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(changes.len(), 1);
        assert!(changes[0]["path"].as_str().unwrap().ends_with("/@price"));
    }
    #[test]
    fn cannot_exclude_matching_key_or_root() {
        let options = Exclusions {
            ignore_attributes: vec!["id".into()],
            ..Exclusions::default()
        };
        assert!(compare_with_options("<r/>", "<r/>", "id", true, &options).is_err());
        let options = Exclusions {
            ignore_elements: vec!["r".into()],
            ..Exclusions::default()
        };
        assert!(compare_with_options("<r/>", "<r/>", "", true, &options).is_err());
    }
    #[test]
    fn exclusions_match_expanded_names() {
        let options = Exclusions {
            ignore_attributes: vec!["{urn:x}v".into()],
            ..Exclusions::default()
        };
        let r = compare_with_options(
            "<r xmlns:p='urn:x' p:v='1'/>",
            "<r xmlns:q='urn:x' q:v='2'/>",
            "",
            true,
            &options,
        )
        .unwrap();
        assert_eq!(r, "[]");
    }
    #[test]
    fn xpath_targets_are_relative_to_each_document() {
        let options = Exclusions {
            before_targets: vec![XPathTarget {
                path: vec![0],
                attribute: Some("v".into()),
            }],
            after_targets: vec![XPathTarget {
                path: vec![1],
                attribute: Some("v".into()),
            }],
            ..Exclusions::default()
        };
        let raw = compare_with_options(
            "<r><x id='a' v='1'/><x id='b'/></r>",
            "<r><x id='b'/><x id='a' v='2'/></r>",
            "id",
            true,
            &options,
        )
        .unwrap();
        let changes: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0]["kind"], "moved");
    }
    #[test]
    fn xpath_cannot_exclude_manual_key_or_root() {
        let opts = Exclusions {
            before_targets: vec![XPathTarget {
                path: vec![0],
                attribute: Some("id".into()),
            }],
            ..Exclusions::default()
        };
        assert!(compare_with_options("<r><x id='a'/></r>", "<r/>", "id", true, &opts).is_err());
        let opts = Exclusions {
            before_targets: vec![XPathTarget {
                path: vec![],
                attribute: None,
            }],
            ..Exclusions::default()
        };
        assert!(compare_with_options("<r/>", "<r/>", "", true, &opts).is_err());
    }
    #[test]
    fn composite_key_matches_and_moves() {
        let a =
            "<r><x code='a' shop='1' price='10'/><x code='a' shop='2'/><x code='b' shop='1'/></r>";
        let b =
            "<r><x code='a' shop='2'/><x code='b' shop='1'/><x code='a' shop='1' price='12'/></r>";
        let raw = compare(a, b, "code\nshop", true).unwrap();
        let c: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(), 2);
        assert!(c.iter().all(|v| v["matched_by"] == "code, shop"));
        assert!(c.iter().all(|v| v["path"]
            .as_str()
            .unwrap()
            .contains("@code='a' and @shop='1'")));
    }
    #[test]
    fn composite_key_missing_is_uncertain() {
        let raw = compare(
            "<r><x code='a' shop='1'/><x code='b'/></r>",
            "<r><x code='a' shop='1'/><x code='b' shop='2'/></r>",
            "code\nshop",
            true,
        )
        .unwrap();
        let c: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
        assert_eq!(c[0]["detail"], "Clé composée incomplète");
    }
    #[test]
    fn composite_key_cannot_contain_excluded_component() {
        let opts = Exclusions {
            ignore_attributes: vec!["shop".into()],
            ..Exclusions::default()
        };
        assert!(compare_with_options("<r/>", "<r/>", "code\nshop", true, &opts).is_err());
    }
    #[test]
    fn xpath_key_literal_quotes_are_escaped() {
        assert_eq!(xpath_literal("a'b"), "\"a'b\"");
        assert_eq!(xpath_literal("a'b\"c"), "concat('a', \"'\", 'b\"c')");
    }
    #[test]
    fn changed_paths_include_valid_destination_paths() {
        let c = changes("<a x='1'><v>1</v></a>", "<b x='2'><v>2</v></b>");
        let attribute = c
            .iter()
            .find(|item| item["path"] == "/a/@x")
            .expect("root attribute change");
        assert_eq!(attribute["after_path"], "/b/@x");
        let text = c
            .iter()
            .find(|item| item["path"] == "/a/v[1]/node()")
            .expect("nested text change");
        assert_eq!(text["after_path"], "/b/v[1]/node()");
        let c = changes(
            "<r xmlns:p='urn:r'><p:item p:v='1'/></r>",
            "<r xmlns:q='urn:r'><q:item q:v='2'/></r>",
        );
        assert_eq!(c.len(), 1, "{c:?}");
        assert_eq!(c[0]["path"], "/r/Q{urn:r}item[1]/@Q{urn:r}v");
        assert_eq!(c[0]["after_path"], serde_json::Value::Null);
    }
    #[test]
    fn automatic_key_does_not_relabel_distinct_identifiers() {
        let c: Vec<serde_json::Value> = serde_json::from_str(
            &compare("<r><x id='a'/></r>", "<r><x id='b'/></r>", "", true).unwrap(),
        )
        .unwrap();
        assert_eq!(c.len(), 2, "{c:?}");
        assert!(c.iter().any(|v| v["kind"] == "added"));
        assert!(c.iter().any(|v| v["kind"] == "removed"));
    }
    #[test]
    fn detects_swap_between_parents() {
        let a = "<r><s id='a'><p id='p'/></s><s id='b'><p id='q'/></s></r>";
        let b = "<r><s id='a'><p id='q'/></s><s id='b'><p id='p'/></s></r>";
        let c: Vec<serde_json::Value> =
            serde_json::from_str(&compare(a, b, "", true).unwrap()).unwrap();
        assert_eq!(c.len(), 2, "{c:?}");
        assert!(c
            .iter()
            .all(|v| v["kind"] == "moved" && v["cross_parent"] == true));
    }
    #[test]
    fn identifies_cross_parent_move_and_modification() {
        let a = "<r><section id='a'><p id='p' v='1'/></section><section id='b'/></r>";
        let b = "<r><section id='a'/><section id='b'><p id='p' v='2'/></section></r>";
        let c = changes(a, b);
        assert_eq!(c.len(), 2, "{c:?}");
        assert_eq!(c[0]["kind"], "moved");
        assert_eq!(c[0]["detail"], "Changement de parent");
        assert_eq!(c[0]["before_position"], serde_json::json!([0, 0]));
        assert_eq!(c[0]["after_position"], serde_json::json!([1, 0]));
        assert_eq!(
            c[0]["destination_before_parent_position"],
            serde_json::json!([1])
        );
        assert_eq!(c[1]["kind"], "modified");
        assert!(c[1]["path"].as_str().unwrap().ends_with("/@v"));
    }
    #[test]
    fn cross_parent_supports_composite_identity() {
        let a="<r><s code='a' shop='1'><p code='x' shop='1' price='5'/></s><s code='b' shop='1'/></r>";
        let b="<r><s code='a' shop='1'/><s code='b' shop='1'><p code='x' shop='1' price='6'/></s></r>";
        let c: Vec<serde_json::Value> =
            serde_json::from_str(&compare(a, b, "code\nshop", true).unwrap()).unwrap();
        assert_eq!(c.len(), 2, "{c:?}");
        assert_eq!(c[0]["detail"], "Changement de parent");
        assert_eq!(c[0]["matched_by"], "code, shop");
        assert!(c[1]["path"].as_str().unwrap().ends_with("/@price"));
    }
    #[test]
    fn cross_parent_can_use_unique_alternative_key() {
        let a="<r><s id='a'><p id='p' uuid='u1'/></s><s id='b'/><s id='c'><p id='p' uuid='u2'/></s></r>";
        let b="<r><s id='a'/><s id='b'><p id='p' uuid='u1'/></s><s id='c'><p id='p' uuid='u2'/></s></r>";
        let c: Vec<serde_json::Value> =
            serde_json::from_str(&compare(a, b, "", true).unwrap()).unwrap();
        assert_eq!(c.len(), 1, "{c:?}");
        assert_eq!(c[0]["detail"], "Changement de parent");
        assert_eq!(c[0]["matched_by"], "uuid");
    }
    #[test]
    fn refuses_cross_parent_identity_when_globally_duplicated() {
        let a = "<r><s id='a'><p id='p'/></s><s id='b'/><s id='c'><p id='p'/></s></r>";
        let b = "<r><s id='a'/><s id='b'><p id='p'/></s><s id='c'><p id='p'/></s></r>";
        let c = changes(a, b);
        assert!(!c.iter().any(|item| item["cross_parent"] == true));
        assert!(c.iter().any(|item| item["kind"] == "uncertain"));
    }
    #[test]
    fn mixed_content_has_matched_child_positions() {
        let c = changes(
            "<r>avant <x id='a'/> fin</r>",
            "<r>après <x id='a'/> fin</r>",
        );
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["content_pairs"], serde_json::json!([[0, 0]]));
    }
    #[test]
    fn moved_nodes_have_stationary_anchors() {
        let c = changes(
            "<r><x id='a'/><x id='b'/><x id='c'/><x id='d'/></r>",
            "<r><x id='c'/><x id='d'/><x id='a'/><x id='b'/></r>",
        );
        assert_eq!(c.len(), 2);
        for item in c {
            assert_eq!(item["kind"], "moved");
            assert_eq!(item["before_parent_position"], serde_json::json!([]));
            assert_eq!(item["after_parent_position"], serde_json::json!([]));
            assert_eq!(item["before_next_position"], serde_json::json!([0]));
        }
    }
    #[test]
    fn insertion_has_parent_and_neighbor_positions() {
        let c = changes(
            "<r><x id='a'/><x id='c'/></r>",
            "<r><x id='a'/><x id='b'/><x id='c'/></r>",
        );
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "added");
        assert_eq!(c[0]["before_parent_position"], serde_json::json!([]));
        assert_eq!(c[0]["after_parent_position"], serde_json::json!([]));
        assert_eq!(c[0]["before_previous_position"], serde_json::json!([0]));
        assert_eq!(c[0]["before_next_position"], serde_json::json!([1]));
        assert_eq!(c[0]["after_position"], serde_json::json!([1]));
    }
    #[test]
    fn removal_has_original_parent_positions() {
        let c = changes("<r><x id='a'/></r>", "<r/>");
        assert_eq!(c[0]["kind"], "removed");
        assert_eq!(c[0]["before_parent_position"], serde_json::json!([]));
        assert_eq!(c[0]["after_parent_position"], serde_json::json!([]));
    }
    #[test]
    fn positions_keep_original_indexes_after_exclusion() {
        let options = Exclusions {
            ignore_elements: vec!["skip".into()],
            ..Exclusions::default()
        };
        let raw = compare_with_options(
            "<r><skip/><x id='a' v='1'/></r>",
            "<r><x id='a' v='2'/><skip/></r>",
            "id",
            true,
            &options,
        )
        .unwrap();
        let c: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["before_position"], serde_json::json!([1]));
        assert_eq!(c[0]["after_position"], serde_json::json!([0]));
    }
    #[test]
    fn xpath_paths_keep_original_same_name_sibling_rank() {
        let target = || XPathTarget {
            path: vec![0],
            attribute: None,
        };
        let options = Exclusions {
            before_targets: vec![target()],
            after_targets: vec![target()],
            ..Exclusions::default()
        };
        let raw = compare_with_options(
            "<r><b v='0'/><b v='1'/></r>",
            "<r><b v='0'/><b v='2'/></r>",
            "",
            true,
            &options,
        )
        .unwrap();
        let c: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(), 1, "{c:?}");
        assert_eq!(c[0]["path"], "/r/b[2]/@v");
        let c = changes("<r><a/><b v='1'/></r>", "<r><a/><b v='2'/></r>");
        assert_eq!(c.len(), 1, "{c:?}");
        assert_eq!(c[0]["path"], "/r/b[1]/@v");
    }
    #[test]
    fn locations_follow_moved_element() {
        let c = changes(
            "<r>\n <x id='a' v='1'/>\n <x id='b'/>\n <x id='c'/>\n</r>",
            "<r>\n <x id='b'/>\n <x id='c'/>\n <x id='a' v='2'/>\n</r>",
        );
        assert_eq!(c.len(), 2);
        for item in c {
            assert_eq!(item["before_line"], 2);
            assert_eq!(item["after_line"], 4);
            assert!(item["before_context"].as_str().unwrap().contains("v='1'"));
            assert!(item["after_context"].as_str().unwrap().contains("v='2'"));
        }
    }
    #[test]
    fn invalid_syntax_cannot_be_equal() {
        let cases = [
            "<1root/>",
            "<root bad<name='x'/>",
            "<root a='<bad'/>",
            "<root>abc]]>def</root>",
            "<root><!-- invalid -- comment --></root>",
            "<root>\u{1}</root>",
            "<?xml version='2.0'?><root/>",
            "<root/><?xml version='1.0'?>",
            "<root xmlns:p=''/>",
            "<root xmlns:xml='bad'/>",
            "<root xmlns:bad='http://www.w3.org/XML/1998/namespace'/>",
            "<root>&#x1;</root>",
            "<root a='&#0;'/>",
        ];
        let accepted: Vec<_> = cases
            .into_iter()
            .filter(|value| parse(value).is_ok())
            .collect();
        assert!(accepted.is_empty(), "Documents acceptés : {accepted:?}");
    }
    #[test]
    fn accepted_unicode_and_reserved_namespace() {
        assert!(parse("<résultat xmlns:xml='http://www.w3.org/XML/1998/namespace' xml:lang='fr'>é 🦀 &#x9;</résultat>").is_ok());
    }
    #[test]
    fn outside_comments_and_instructions_are_compared() {
        let c = changes(
            "<!-- avant -->\n<?work old?>\n<r/>\n<!-- fin -->",
            "<!-- après -->\n<?work old?>\n<r/>\n<!-- fin -->",
        );
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["path"], "/prologue()/node()");
        assert_eq!(c[0]["before_line"], 1);
        assert_eq!(c[0]["after_line"], 1);
        assert_eq!(c[0]["before_position"], serde_json::Value::Null);
        let c = changes("<r/>\n<?go old?>", "<r/>\n<?go new?>");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["path"], "/épilogue()/node()");
        assert_eq!(c[0]["before_line"], 2);
    }
    #[test]
    fn ignored_outside_comments_preserve_instruction_differences() {
        let options = Exclusions {
            ignore_comments: true,
            ..Exclusions::default()
        };
        let raw = compare_with_options(
            "<!-- a --><r/><!-- z -->",
            "<!-- b --><r/><!-- y -->",
            "",
            true,
            &options,
        )
        .unwrap();
        assert_eq!(raw, "[]");
        let raw = compare_with_options(
            "<!-- a --><?work one?><r/>",
            "<!-- b --><?work two?><r/>",
            "",
            true,
            &options,
        )
        .unwrap();
        let c: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["path"], "/prologue()/node()");
    }
    #[test]
    fn reorder_within_marker_gap_is_only_a_move() {
        for marker in ["<!--note-->", "<?job ok?>"] {
            let a = format!("<r>{marker}<a/><b/></r>");
            let b = format!("<r>{marker}<b/><a/></r>");
            for (from, to) in [(&a, &b), (&b, &a)] {
                let c = changes(from, to);
                assert_eq!(c.len(), 1, "{c:?}");
                assert_eq!(c[0]["kind"], "moved");
            }
            let crossing = format!("<r><a/>{marker}<b/></r>");
            assert_eq!(changes(&a, &crossing)[0]["path"], "/r/node()");
        }
    }

    #[test]
    fn hidden_siblings_cannot_make_a_key_unique_in_the_original() {
        let options = Exclusions {
            before_targets: vec![XPathTarget {
                path: vec![0],
                attribute: None,
            }],
            ..Exclusions::default()
        };
        let raw = compare_with_options(
            "<r><b id='x'/><b id='x' v='1'/></r>",
            "<r><b id='x' v='2'/></r>",
            "",
            true,
            &options,
        )
        .unwrap();
        let c: Vec<serde_json::Value> = serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["path"], "/r/b[2]/@v");
        assert_eq!(c[0]["after_path"], "/r/b[@id='x']/@v");
        assert_eq!(c[0]["matched_by"], "id");
    }

    #[test]
    fn child_insertions_do_not_duplicate_ordered_content_changes() {
        for (old, new) in [
            ("<r><a/><!--note--></r>", "<r><a/><!--note--><b/></r>"),
            ("<r><!--note--><a/></r>", "<r><!--note--><a/><b/></r>"),
            ("<r><a/><?job ok?></r>", "<r><a/><?job ok?><b/></r>"),
        ] {
            let c = changes(old, new);
            assert_eq!(c.len(), 1, "{old} -> {new}: {c:?}");
            assert_eq!(c[0]["kind"], "added");
        }
        let c = changes("<r><a/><!--note--><b/></r>", "<r><a/><!--note--></r>");
        assert_eq!(c.len(), 1, "{c:?}");
        assert_eq!(c[0]["kind"], "removed");

        let c = changes("<r><!--note--><a/></r>", "<r><a/><!--note--></r>");
        assert_eq!(c.len(), 1, "{c:?}");
        assert_eq!(c[0]["path"], "/r/node()");
        let options = Exclusions {
            ignore_comments: true,
            ..Exclusions::default()
        };
        assert_eq!(
            compare_with_options(
                "<r><!--note--><a/></r>",
                "<r><a/><!--note--></r>",
                "",
                true,
                &options
            )
            .unwrap(),
            "[]"
        );

        let c = changes("<r><?job ok?><a/></r>", "<r><a/><?job ok?></r>");
        assert_eq!(c.len(), 1, "{c:?}");
        let options = Exclusions {
            ignore_comments: true,
            ..Exclusions::default()
        };
        assert_eq!(
            compare_with_options(
                "<r><?job ok?><a/></r>",
                "<r><a/><?job ok?></r>",
                "",
                true,
                &options
            )
            .unwrap()
            .matches("\"kind\"")
            .count(),
            1
        );
    }
    #[test]
    fn numeric_references_in_internal_entities_are_processed_at_declaration() {
        let dtd = "<!DOCTYPE r [<!ENTITY x '&#60;a/&#62;'>]>";
        let a = format!("{dtd}<r>&x;</r>");
        let b = format!("{dtd}<r>&lt;a/&gt;</r>");
        assert!(compare(&a, &b, "", true).unwrap_err().contains("balisage"));
        let xml = "<!DOCTYPE r [<!ENTITY x '&lt;a/&gt;'>]><r>&x;</r>";
        assert!(changes(xml, &xml.replace("&x;", "&lt;a/&gt;")).is_empty());
        let xml = "<!DOCTYPE r [<!ENTITY x '&#38;amp;'>]><r>&x;</r>";
        assert!(changes(xml, &xml.replace("&x;", "&amp;")).is_empty());
        assert_eq!(changes(xml, &xml.replace("&x;", "&amp;amp;")).len(), 1);
        let xml = "<!DOCTYPE r [<!ENTITY x '&#9;'>]><r v='&x;'/>";
        assert!(changes(xml, &xml.replace("&x;", " ")).is_empty());
        assert_eq!(changes(xml, &xml.replace("&x;", "&#9;")).len(), 1);
        let xml = "<!DOCTYPE r [<!ENTITY x '&#13;'>]><r>&x;</r>";
        assert!(changes(xml, &xml.replace("&x;", "&#13;")).is_empty());
    }
    #[test]
    fn doctype_with_quoted_angle_brackets_preserves_offsets() {
        let dtd = "<?xml version='1.0'?>\n<!--avant--><!DOCTYPE r [\n<!ENTITY x 'é > b'>\n] ><?job ok?>\n";
        let a = format!("{dtd}<r>&x;</r>");
        assert!(changes(&a, &a.replace("&x;", "é &gt; b")).is_empty());
        let d = changes(&a, &a.replace("&x;", "abc"));
        assert_eq!(d.len(), 1);
        assert_eq!(d[0]["before_offset"], dtd.len());
        assert_eq!(d[0]["before_line"], 5);
        let doc = parse(&a).unwrap();
        assert_eq!(doc.prologue.len(), 2);
        assert_eq!(doc.doctype.unwrap().offset, dtd.find("<!DOCTYPE").unwrap());
        assert_eq!(changes(&a, &a.replace("é > b", "é > c")).len(), 2);
    }
    #[test]
    fn whitespace_slots_between_fixed_markers() {
        for marker in ["<!--c-->", "<?job ok?>"] {
            let a = format!("<r xml:space='preserve'>{marker} <a/> <b/> </r>");
            let b = format!("<r xml:space='preserve'>{marker} <b/> <a/> </r>");
            let c = changes(&a, &b);
            assert_eq!(c.len(), 1);
            assert_eq!(c[0]["kind"], "moved");
            assert_eq!(changes(&a, &b.replace(" <a/>", "  <a/>")).len(), 2);
            let across = format!("<r xml:space='preserve'> <a/> {marker}<b/> </r>");
            assert_eq!(changes(&a, &across)[0]["path"], "/r/node()");
        }
    }
    #[test]
    fn qualified_uncertain_group_paths() {
        let a = "<r xmlns:p='urn:g'><p:x id='z'/><p:x id='z'/></r>";
        let b = "<s xmlns:p='urn:g'><p:x id='z'/><p:x id='z'/></s>";
        for key in ["id", "id\ncode"] {
            let c: Vec<serde_json::Value> =
                serde_json::from_str(&compare(a, b, key, true).unwrap()).unwrap();
            let group = c.iter().find(|c| c["kind"] == "uncertain").unwrap();
            assert_eq!(group["path"], "/r/Q{urn:g}x");
            assert_eq!(group["after_path"], "/s/Q{urn:g}x");
        }
    }
    #[test]
    fn source_context_respects_xml_line_breaks() {
        for sep in ["\n", "\r\n", "\r"] {
            let input = format!("<r>{sep}<x a='1'/>{sep}</r>");
            let result = changes(&input, &input.replace('1', "2"));
            assert_eq!(result[0]["before_context"], "<x a='1'/>");
            assert_eq!(result[0]["after_context"], "<x a='2'/>");
        }
    }

    #[test]
    fn accepts_plain_doctype_and_detects_changes() {
        assert_eq!(changes("<!DOCTYPE r><r/>", "<!DOCTYPE r><r/>").len(), 0);
        let c = changes("<!DOCTYPE r><r/>", "<r/>");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["path"], "/doctype()");
        assert_eq!(c[0]["detail"], "Déclaration DOCTYPE");
        assert!(compare("<!DOCTYPE x><r/>", "<r/>", "id", true).is_err());
        let namespaced = "<!DOCTYPE p:r><p:r xmlns:p='urn:r'/>";
        assert_eq!(changes(namespaced, namespaced).len(), 0);
    }
    #[test]
    fn external_dtd_is_not_fetched_or_claimed_complete() {
        let x = "<!DOCTYPE r SYSTEM 'https://example.invalid/x.dtd'><r/>";
        let c = changes(x, x);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
        assert_eq!(c[0]["path"], "/doctype()");
    }
    #[test]
    fn internal_text_entities_are_compared_and_bounded() {
        let a="<!DOCTYPE r [<!ENTITY base 'salut'><!ENTITY msg '&base; monde'>]><r a='&msg;'>&msg;</r>";
        let b="<!DOCTYPE r [<!ENTITY base 'salut'><!ENTITY msg '&base; monde'>]><r a='salut monde'>salut monde</r>";
        assert_eq!(changes(a, b).len(), 0);
        let invalid_unused = "<!DOCTYPE r [<!ENTITY a '&#0;'>]><r/>";
        assert!(compare(invalid_unused, invalid_unused, "", true).is_err());
        let invalid_name = "<!DOCTYPE r [<!ENTITY a '&;'>]><r/>";
        assert!(compare(invalid_name, invalid_name, "", true).is_err());
        let recursive = "<!DOCTYPE r [<!ENTITY a '&a;'>]><r>&a;</r>";
        assert!(compare(recursive, recursive, "", true)
            .unwrap_err()
            .contains("récursive"));
        let markup = "<!DOCTYPE r [<!ENTITY a '<x/>'>]><r>&a;</r>";
        assert!(compare(markup, markup, "", true)
            .unwrap_err()
            .contains("balisage"));
        let parameter = "<!DOCTYPE r [<!ENTITY a '%x;'>]><r>&a;</r>";
        assert!(compare(parameter, parameter, "", true)
            .unwrap_err()
            .contains("paramètres"));
        let external = "<!DOCTYPE r [<!ENTITY a SYSTEM 'https://example.invalid/x'>]><r>&a;</r>";
        assert!(compare(external, external, "", true)
            .unwrap_err()
            .contains("externe"));
        let expansion = format!(
            "<!DOCTYPE r [<!ENTITY a '{}'>]><r>&a;</r>",
            "x".repeat(1_048_577)
        );
        assert!(compare(&expansion, &expansion, "", true)
            .unwrap_err()
            .contains("volumineuse"));
    }
    #[test]
    fn default_dtd_attributes_are_reported_incomplete() {
        let harmless="<!DOCTYPE r [<!-- <!ATTLIST r code CDATA 'a'> --><!ENTITY x '<!ATTLIST r code CDATA \"b\">'>]><r/>";
        assert_eq!(changes(harmless, harmless).len(), 0);
        let x = "<!DOCTYPE r [<!ATTLIST r code CDATA 'a'>]><r/>";
        let c = changes(x, x);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["kind"], "uncertain");
    }
    #[test]
    fn invalid_xml_is_error() {
        assert!(compare("<a>", "<a/>", "id", true).is_err());
    }
    #[test]
    fn change_offsets_are_utf8_byte_positions() {
        let a = "<r>é😀<x id='a' v='1'/></r>";
        let b = "<r>é😀<x id='a' v='2'/></r>";
        let c = changes(a, b);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["before_offset"], a.find("<x").unwrap());
        assert_eq!(c[0]["after_offset"], b.find("<x").unwrap());
    }
    #[test]
    fn insertion_is_not_move() {
        let result = compare(
            "<r><x id='a'/><x id='b'/></r>",
            "<r><x id='z'/><x id='a'/><x id='b'/></r>",
            "id",
            true,
        )
        .unwrap();
        assert!(result.contains("added"));
        assert!(!result.contains("moved"));
    }
}
