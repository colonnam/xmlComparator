use quick_xml::{events::Event, Reader};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use wasm_bindgen::prelude::*;
use std::hash::{Hash, Hasher};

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
    preserve_space: bool,
    offset: usize,
    line: usize,
    source_index: usize,
}
impl PartialEq for Node {
    fn eq(&self, other: &Self) -> bool {
        self.name == other.name && self.attrs == other.attrs && self.content == other.content
            && self.children == other.children && self.preserve_space == other.preserve_space
    }
}
impl Eq for Node {}

fn expanded_name(name: &str, namespaces: &HashMap<String, String>, element: bool) -> Result<String, String> {
    let (prefix, local) = match name.split_once(':') {
        Some((p,l)) if !p.is_empty() && !l.is_empty() && !l.contains(':') => (Some(p), l),
        Some(_) => return Err(format!("Nom XML invalide : {name}")),
        None => (None,name),
    };
    let uri = match prefix {
        Some("xml") => Some("http://www.w3.org/XML/1998/namespace"),
        Some(p) => Some(namespaces.get(p).ok_or_else(|| format!("Préfixe XML non déclaré : {p}"))?.as_str()),
        None if element => namespaces.get("").map(String::as_str),
        None => None,
    };
    Ok(match uri { Some(u) if !u.is_empty() => format!("{{{u}}}{local}"), _ => local.to_string() })
}

fn validate_xml_characters(value: &str) -> Result<(), String> {
    if let Some(ch) = value.chars().find(|&c| !matches!(c as u32, 0x9 | 0xA | 0xD | 0x20..=0xD7FF | 0xE000..=0xFFFD | 0x10000..=0x10FFFF)) {
        return Err(format!("Caractère interdit en XML 1.0 : U+{:04X}",ch as u32));
    }
    Ok(())
}

fn validate_entity_literal(raw:&str)->Result<(),String> {
    use xmlparser::XmlCharExt;
    validate_xml_characters(raw)?;
    let mut remaining=raw;
    while let Some(start)=remaining.find(['&','%']) {
        let tail=&remaining[start..];
        let end=tail.find(';').ok_or("Référence incomplète dans une entité DTD")?;
        let name=&tail[1..end];
        if tail.starts_with('&') && name.starts_with('#') {
            let value=quick_xml::escape::unescape(&tail[..=end]).map_err(|e|format!("Référence DTD invalide : {e}"))?;
            validate_xml_characters(&value)?;
        } else {
            let mut chars=name.chars();
            if !chars.next().is_some_and(|c|c.is_xml_name_start()) || !chars.all(|c|c.is_xml_name()) {
                return Err("Nom de référence d’entité DTD invalide".into());
            }
        }
        remaining=&tail[end+1..];
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum EntityDecl<'a> { Internal(&'a str), External }

// La DTD est locale au document. Les ressources externes ne sont jamais
// ouvertes. Limiter travail et expansion évite les entités récursives ou explosives.
fn decode_entities(raw:&str, entities:&HashMap<&str,EntityDecl<'_>>, stack:&mut Vec<String>, work:&mut usize, expanded:&mut usize) -> Result<String,String> {
    const MAX_ENTITY:usize=1024*1024;
    if !stack.is_empty() {
        *work=work.checked_sub(raw.len()).ok_or("Limite de traitement des entités DTD dépassée")?;
        if raw.contains('<') {return Err("Les entités DTD contenant du balisage ne sont pas prises en charge.".into())}
        if raw.contains('%') {return Err("Les entités paramètres DTD ne sont pas prises en charge.".into())}
    }
    let mut out=String::new(); let mut remaining=raw;
    while let Some(start)=remaining.find('&') {
        out.push_str(&remaining[..start]);
        let tail=&remaining[start..];
        let end=tail.find(';').ok_or("Référence d’entité XML incomplète")?;
        let reference=&tail[..=end]; let name=&tail[1..end];
        if name.starts_with('#') || matches!(name,"amp"|"lt"|"gt"|"quot"|"apos") {
            let value=quick_xml::escape::unescape(reference).map_err(|e|format!("Référence XML invalide : {e}"))?;
            out.push_str(&value);
        } else {
            if stack.len()>=16 || stack.iter().any(|entry|entry==name) {return Err(format!("Entité DTD récursive ou trop profonde : {name}"))}
            match entities.get(name) {
                Some(EntityDecl::External) => return Err(format!("Entité externe non chargée : {name}")),
                Some(EntityDecl::Internal(value)) => {
                    stack.push(name.to_string());
                    let replacement=decode_entities(value,entities,stack,work,expanded)?;
                    stack.pop();
                    *expanded=expanded.checked_sub(replacement.len()).ok_or("Limite d’expansion des entités DTD dépassée")?;
                    out.push_str(&replacement);
                }
                None => return Err(format!("Entité non déclarée ou disponible uniquement dans une DTD externe : {name}")),
            }
        }
        if !stack.is_empty() && out.len()>MAX_ENTITY {return Err("Entité DTD trop volumineuse".into())}
        remaining=&tail[end+1..];
    }
    if !stack.is_empty() && out.len().saturating_add(remaining.len())>MAX_ENTITY {return Err("Entité DTD trop volumineuse".into())}
    out.push_str(remaining);
    Ok(out)
}

fn append_text(content: &mut Vec<Content>, value: &str) {
    if let Some(Content::Text(last)) = content.last_mut() { last.push_str(value); }
    else { content.push(Content::Text(value.to_string())); }
}

#[derive(Debug)]
struct Outside {
    content: Content,
    offset: usize,
    line: usize,
}
fn dtd_has_attlist(value:&str)->bool {
    let bytes=value.as_bytes(); let mut i=0;
    while i<bytes.len() {
        if bytes[i..].starts_with(b"<!--") {
            i+=4;
            while i<bytes.len() && !bytes[i..].starts_with(b"-->") {i+=1;}
            i=(i+3).min(bytes.len());
        } else if bytes[i]==b'\'' || bytes[i]==b'"' {
            let quote=bytes[i]; i+=1;
            while i<bytes.len() && bytes[i]!=quote {i+=1;}
            i=(i+1).min(bytes.len());
        } else if bytes[i..].starts_with(b"<!ATTLIST") {return true}
        else {i+=1;}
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
    let mut doctype_name: Option<String> = None;
    let mut dtd_incomplete = false;
    let mut entities:HashMap<&str,EntityDecl<'_>>=HashMap::new();
    for token in xmlparser::Tokenizer::from(input) {
        match token.map_err(|error| format!("XML invalide : {error}"))? {
            xmlparser::Token::DtdStart {name,external_id,..} | xmlparser::Token::EmptyDtd {name,external_id,..} => {
                doctype_name = Some(name.as_str().to_string());
                dtd_incomplete |= external_id.is_some();
            }
            xmlparser::Token::EntityDeclaration {name,definition,span} => {
                if let xmlparser::EntityDefinition::EntityValue(value)=definition {validate_entity_literal(value.as_str())?;}
                if span.as_str().trim_start_matches("<!ENTITY").trim_start().starts_with('%') {dtd_incomplete=true;}
                else {
                    if entities.len()>=4096 {return Err("Trop de déclarations d’entités DTD".into())}
                    let definition=match definition {
                        xmlparser::EntityDefinition::EntityValue(value)=>EntityDecl::Internal(value.as_str()),
                        xmlparser::EntityDefinition::ExternalId(_)=>EntityDecl::External,
                    };
                    entities.entry(name.as_str()).or_insert(definition);
                }
            }
            _ => {}
        }
    }
    let mut reader = Reader::from_str(input);
    reader.config_mut().trim_text(false);
    reader.config_mut().check_end_names = true;
    let mut stack: Vec<Node> = Vec::new();
    let mut scopes: Vec<HashMap<String,String>> = Vec::new();
    let mut root = None;
    let mut prologue = Vec::new();
    let mut epilogue = Vec::new();
    let mut doctype = None;
    let mut entity_work=8*1024*1024;
    let mut entity_expansion=8*1024*1024;
    let newlines: Vec<usize> = input.bytes().enumerate().filter_map(|(i,b)| (b == b'\n').then_some(i)).collect();
    loop {
        let offset = reader.buffer_position() as usize;
        let line = newlines.partition_point(|&i| i < offset) + 1;
        let event = reader.read_event().map_err(|e| format!("XML invalide à l’octet {} : {e}", reader.error_position()))?;
        match event {
            Event::Start(ref e) | Event::Empty(ref e) => {
                if stack.len() >= 512 { return Err("Profondeur XML supérieure à 512 éléments".into()); }
                let mut scope = scopes.last().cloned().unwrap_or_default();
                let mut raw_attrs = Vec::new();
                for a in e.attributes() {
                    let a = a.map_err(|e| e.to_string())?;
                    let key = std::str::from_utf8(a.key.as_ref()).map_err(|e| e.to_string())?.to_string();
                    let raw=std::str::from_utf8(a.value.as_ref()).map_err(|e|e.to_string())?;
                    let value=decode_entities(raw,&entities,&mut Vec::new(),&mut entity_work,&mut entity_expansion)?;
                    validate_xml_characters(&value)?;
                    const XML_URI: &str = "http://www.w3.org/XML/1998/namespace";
                    const XMLNS_URI: &str = "http://www.w3.org/2000/xmlns/";
                    if key == "xmlns" {
                        if value == XML_URI || value == XMLNS_URI { return Err("Espace de noms par défaut réservé".into()); }
                        scope.insert(String::new(),value);
                    }
                    else if let Some(prefix) = key.strip_prefix("xmlns:") {
                        if prefix == "xmlns" || value.is_empty() || value == XMLNS_URI ||
                            (prefix == "xml" && value != XML_URI) || (prefix != "xml" && value == XML_URI) {
                            return Err(format!("Déclaration d’espace de noms invalide : {key}"));
                        }
                        scope.insert(prefix.to_string(), value);
                    }
                    else { raw_attrs.push((key,value)); }
                }
                let name = std::str::from_utf8(e.name().as_ref()).map_err(|e|e.to_string())?.to_string();
                if stack.is_empty() && root.is_none() && doctype_name.as_deref().is_some_and(|expected|expected!=name) {
                    return Err("Le nom du DOCTYPE ne correspond pas à l’élément racine.".into());
                }
                let name = expanded_name(&name, &scope, true)?;
                let mut attrs = BTreeMap::new();
                for (key,value) in raw_attrs {
                    let key = expanded_name(&key,&scope,false)?;
                    if attrs.insert(key, value).is_some() { return Err("Attribut dupliqué".into()); }
                }
                let preserve_space = match attrs.get("{http://www.w3.org/XML/1998/namespace}space").map(String::as_str) {
                    Some("preserve") => true, Some("default") => false,
                    Some(_) => return Err("Valeur xml:space invalide".into()),
                    None => stack.last().map(|n|n.preserve_space).unwrap_or(false)
                };
                let source_index=stack.last().map_or(0, |parent|parent.children.len());
                let node = Node { name, attrs, content:Vec::new(), children: Vec::new(), preserve_space, offset, line, source_index };
                if matches!(event, Event::Empty(_)) {
                    if let Some(parent) = stack.last_mut() { parent.content.push(Content::Child); parent.children.push(node) }
                    else if root.replace(node).is_some() { return Err("Plusieurs éléments racines".into()) }
                } else { stack.push(node); scopes.push(scope); }
            }
            Event::End(_) => {
                let node = stack.pop().ok_or("Balise fermante inattendue")?;
                scopes.pop();
                if let Some(parent) = stack.last_mut() { parent.content.push(Content::Child); parent.children.push(node) }
                else if root.replace(node).is_some() { return Err("Plusieurs éléments racines".into()) }
            }
            Event::Text(e) => {
                let raw=std::str::from_utf8(e.as_ref()).map_err(|e|e.to_string())?;
                let value=decode_entities(raw,&entities,&mut Vec::new(),&mut entity_work,&mut entity_expansion)?;
                validate_xml_characters(&value)?;
                if let Some(node) = stack.last_mut() { append_text(&mut node.content, &value); }
                else if !value.trim().is_empty() { return Err("Texte hors de la racine".into()); }
            }
            Event::CData(e) => {
                let value = std::str::from_utf8(e.as_ref()).map_err(|e|e.to_string())?;
                if let Some(node) = stack.last_mut() { append_text(&mut node.content, value) }
                else { return Err("CDATA hors de la racine".into()) }
            }
            Event::Comment(e) => {
                let value = std::str::from_utf8(e.as_ref()).map_err(|e|e.to_string())?;
                if let Some(node) = stack.last_mut() { node.content.push(Content::Comment(value.to_string())); }
                else {
                    let entry=Outside {content:Content::Comment(value.to_string()),offset,line};
                    if root.is_some() {epilogue.push(entry)} else {prologue.push(entry)}
                }
            }
            Event::PI(e) => {
                let value=std::str::from_utf8(e.as_ref()).map_err(|e|e.to_string())?;
                if let Some(node)=stack.last_mut() { node.content.push(Content::ProcessingInstruction(value.to_string())); }
                else {
                    let entry=Outside {content:Content::ProcessingInstruction(value.to_string()),offset,line};
                    if root.is_some() {epilogue.push(entry)} else {prologue.push(entry)}
                }
            }
            Event::DocType(e) => {
                let value=std::str::from_utf8(e.as_ref()).map_err(|e|e.to_string())?;
                if dtd_has_attlist(value) {dtd_incomplete=true;}
                doctype=Some(Outside {content:Content::DocType(value.to_string()),offset,line});
            },
            Event::Eof => break,
            _ => {}
        }
    }
    if !stack.is_empty() { return Err("Document XML incomplet".into()) }
    Ok(Document {root:root.ok_or("Document XML vide")?,prologue,epilogue,doctype,dtd_incomplete})
}

#[derive(Serialize, Debug)]
struct Candidate {
    line: usize,
    offset: usize,
    sibling_position: usize,
    preview: String,
}

fn short(value: &str, limit: usize) -> String {
    let mut chars=value.chars();
    let mut result:String=chars.by_ref().take(limit).collect();
    if chars.next().is_some() { result.push('…'); }
    result
}
fn candidate(node: &Node) -> Candidate {
    let mut preview=format!("<{}",short(&node.name,40));
    for (name,value) in node.attrs.iter().take(3) {
        preview.push_str(&format!(" {}=\"{}\"",short(name,40),short(value,40)));
    }
    if node.attrs.len()>3 { preview.push_str(" …"); }
    preview.push('>');
    if let Some(Content::Text(text))=node.content.iter().find(|c|matches!(c,Content::Text(t) if !t.trim().is_empty())) {
        preview.push_str(&short(text.trim(),60));
    }
    Candidate {line:node.line,offset:node.offset,sibling_position:node.source_index+1,preview}
}
fn candidates(parent: &Node, indices: &[usize]) -> Vec<Candidate> {
    indices.iter().map(|&i|candidate(&parent.children[i])).collect()
}

#[derive(Serialize, Debug)]
struct Change {
    kind: String, path: String, before: Option<String>, after: Option<String>, detail: String,
    before_line: Option<usize>, after_line: Option<usize>,
    before_context: Option<String>, after_context: Option<String>,
    before_position: Option<Vec<usize>>, after_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if="Option::is_none")] before_parent_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if="Option::is_none")] after_parent_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if="Option::is_none")] before_previous_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if="Option::is_none")] before_next_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if="Option::is_none")] content_pairs: Option<Vec<(usize,usize)>>,
    #[serde(skip_serializing_if="Option::is_none")] after_path: Option<String>,
    #[serde(skip_serializing_if="std::ops::Not::not")] cross_parent: bool,
    #[serde(skip_serializing_if="Option::is_none")] destination_before_parent_position: Option<Vec<usize>>,
    #[serde(skip_serializing_if="Option::is_none")] source_after_parent_position: Option<Vec<usize>>,
    matched_by: Option<String>,
    #[serde(skip_serializing_if="Option::is_none")] before_candidates: Option<Vec<Candidate>>,
    #[serde(skip_serializing_if="Option::is_none")] after_candidates: Option<Vec<Candidate>>,
    #[serde(skip_serializing_if="Option::is_none")] before_offset: Option<usize>,
    #[serde(skip_serializing_if="Option::is_none")] after_offset: Option<usize>,
    #[serde(skip)] before_parent_offset: Option<usize>, #[serde(skip)] after_parent_offset: Option<usize>,
    #[serde(skip)] before_previous_offset: Option<usize>, #[serde(skip)] before_next_offset: Option<usize>,
    #[serde(skip)] destination_before_parent_offset: Option<usize>, #[serde(skip)] source_after_parent_offset: Option<usize>,
}
fn change(out: &mut Vec<Change>, kind: &str, path: String, before: Option<String>, after: Option<String>, detail: &str, old: Option<&Node>, new: Option<&Node>) {
    out.push(Change { kind: kind.into(), path, before, after, detail: detail.into(),
        before_line: old.map(|n|n.line), after_line: new.map(|n|n.line),
        before_context: None, after_context: None, before_position: None, after_position: None,
        before_parent_position: None, after_parent_position: None, before_previous_position: None, before_next_position: None, content_pairs: None, after_path: None, cross_parent: false,
        destination_before_parent_position: None, source_after_parent_position: None, matched_by: None,
        before_candidates: None, after_candidates: None,
        before_offset: old.map(|n|n.offset), after_offset: new.map(|n|n.offset),
        before_parent_offset: None, after_parent_offset: None, before_previous_offset: None, before_next_offset: None,
        destination_before_parent_offset: None, source_after_parent_offset: None });
}

fn relevant_content(node: &Node, ignore_ws: bool) -> impl Iterator<Item = &Content> {
    let mixed = node.content.iter().any(|c| matches!(c, Content::Text(t) if !t.trim().is_empty()));
    node.content.iter().filter(move |c| {
        !matches!(c, Content::Child if !mixed)
            && !matches!(c, Content::Text(t) if ignore_ws && !node.preserve_space && !mixed && !node.children.is_empty() && t.trim().is_empty())
    })
}

fn fingerprint(node: &Node, ignore_ws: bool) -> u64 {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    node.name.hash(&mut hash);
    node.attrs.hash(&mut hash);
    for content in relevant_content(node, ignore_ws) { content.hash(&mut hash); }
    for child in &node.children { fingerprint(child, ignore_ws).hash(&mut hash); }
    hash.finish()
}

fn equivalent(a: &Node, b: &Node, ignore_ws: bool) -> bool {
    a.name == b.name && a.attrs == b.attrs
        && relevant_content(a, ignore_ws).eq(relevant_content(b, ignore_ws))
        && a.children.len() == b.children.len()
        && a.children.iter().zip(&b.children).all(|(x,y)| equivalent(x,y,ignore_ws))
}

// Automatic keys are restricted to common identifier names and must be present
// and unique on both sides of a sibling group.
fn detect_keys(a: &Node, b: &Node) -> HashMap<String, String> {
    let mut groups: HashMap<&str, (Vec<&Node>, Vec<&Node>)> = HashMap::new();
    for node in &a.children { groups.entry(&node.name).or_default().0.push(node); }
    for node in &b.children { groups.entry(&node.name).or_default().1.push(node); }
    let mut result = HashMap::new();
    for (name, (left,right)) in groups {
        if left.is_empty() || right.is_empty() { continue; }
        for candidate in ["id", "{http://www.w3.org/XML/1998/namespace}id", "uuid", "code", "key"] {
            let mut l = HashSet::new();
            let mut r = HashSet::new();
            let left_valid = left.iter().all(|n| n.attrs.get(candidate).is_some_and(|v| !v.is_empty() && l.insert(v)));
            let right_valid = right.iter().all(|n| n.attrs.get(candidate).is_some_and(|v| !v.is_empty() && r.insert(v)));
            if left_valid && right_valid {
                result.insert(name.to_string(),candidate.to_string());
                break;
            }
        }
    }
    result
}

fn xpath_literal(value: &str) -> String {
    if !value.contains('\'') { return format!("'{}'",value); }
    if !value.contains('"') { return format!("\"{}\"",value); }
    let parts:Vec<String> = value.split('\'').map(|s|format!("'{}'",s)).collect();
    format!("concat({})",parts.join(", \"'\", "))
}

fn compare_nodes(a: &Node, b: &Node, path: &str, key: &str, ignore_ws: bool, matched_by: Option<&str>, out: &mut Vec<Change>) {
    let direct_start = out.len();
    if a == b { return; }
    if a.name != b.name {
        change(out, "modified", path.into(), Some(a.name.clone()), Some(b.name.clone()), "Nom de l’élément", Some(a), Some(b));
        return;
    }
    for k in a.attrs.keys().chain(b.attrs.keys()).collect::<BTreeSet<_>>() {
        if a.attrs.get(k) != b.attrs.get(k) {
            change(out, "modified", format!("{path}/@{k}"), a.attrs.get(k).cloned(), b.attrs.get(k).cloned(), "Attribut", Some(a), Some(b));
        }
    }
    let old_content = relevant_content(a, ignore_ws).map(|c| format!("{c:?}")).collect::<Vec<_>>();
    let new_content = relevant_content(b, ignore_ws).map(|c| format!("{c:?}")).collect::<Vec<_>>();
    let content_change = if old_content != new_content {
        let index=out.len();
        change(out, "modified", format!("{path}/node()"), Some(old_content.join(" | ")), Some(new_content.join(" | ")), "Texte, commentaire ou ordre du contenu", Some(a), Some(b));
        Some(index)
    } else { None };
    for item in &mut out[direct_start..] { item.matched_by = matched_by.map(str::to_string); }
    let manual_keys: Vec<String> = key.lines().map(str::trim).filter(|s|!s.is_empty()).map(str::to_string).collect();
    let auto_keys = if manual_keys.is_empty() { detect_keys(a,b) } else { HashMap::new() };
    let get_keys = |n: &Node| -> Option<Vec<String>> {
        if manual_keys.is_empty() { auto_keys.get(&n.name).map(|name|vec![name.clone()]) }
        else { Some(manual_keys.clone()) }
    };
    let key_value = |n: &Node| -> Option<Vec<String>> {
        let keys = get_keys(n)?;
        keys.iter().map(|k| n.attrs.get(k).cloned()).collect()
    };
    let mut keys_a: HashMap<(String,Vec<String>), Vec<usize>> = HashMap::new();
    let mut keys_b: HashMap<(String,Vec<String>), Vec<usize>> = HashMap::new();
    for (i,n) in a.children.iter().enumerate() { if let Some(v)=key_value(n) { keys_a.entry((n.name.clone(),v)).or_default().push(i) } }
    for (i,n) in b.children.iter().enumerate() { if let Some(v)=key_value(n) { keys_b.entry((n.name.clone(),v)).or_default().push(i) } }
    let mut pairs = Vec::new();
    let mut used_a = HashSet::new();
    let mut used_b = HashSet::new();
    for (k, ia) in &keys_a {
        if let Some(ib)=keys_b.get(k) {
            if ia.len()==1 && ib.len()==1 { pairs.push((ia[0],ib[0])); used_a.insert(ia[0]); used_b.insert(ib[0]); }
            else {
                change(out,"uncertain",format!("{path}/{}",k.0),None,None,"Identifiant en double", Some(&a.children[ia[0]]), Some(&b.children[ib[0]]));
                let item=out.last_mut().unwrap();
                item.before_candidates=Some(candidates(a,ia));
                item.after_candidates=Some(candidates(b,ib));
                used_a.extend(ia.iter().copied());
                used_b.extend(ib.iter().copied());
            }
        }
    }
    // A partially specified composite key cannot safely identify a node.
    if manual_keys.len() > 1 {
        let mut incomplete_names = BTreeSet::new();
        for n in a.children.iter().chain(&b.children) {
            if key_value(n).is_none() && manual_keys.iter().any(|k|n.attrs.contains_key(k)) {
                incomplete_names.insert(n.name.clone());
            }
        }
        for name in incomplete_names {
            let left: Vec<usize> = a.children.iter().enumerate().filter_map(|(i,n)|
                (n.name==name && !used_a.contains(&i)).then_some(i)).collect();
            let right: Vec<usize> = b.children.iter().enumerate().filter_map(|(i,n)|
                (n.name==name && !used_b.contains(&i)).then_some(i)).collect();
            if !left.is_empty() && !right.is_empty() {
                change(out,"uncertain",format!("{path}/{name}"),None,None,"Clé composée incomplète",Some(&a.children[left[0]]),Some(&b.children[right[0]]));
                let item=out.last_mut().unwrap();
                item.before_candidates=Some(candidates(a,&left));
                item.after_candidates=Some(candidates(b,&right));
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
            exact.entry(fingerprint(node, ignore_ws)).or_default().push_back(j);
        }
    }
    for (i, node) in a.children.iter().enumerate() {
        if used_a.contains(&i) || key_value(node).is_some() { continue; }
        if let Some(candidates) = exact.get_mut(&fingerprint(node, ignore_ws)) {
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
    let mut unmatched_by_name: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i,n) in b.children.iter().enumerate() {
        if !used_b.contains(&i) && !key_value(n).is_some() { unmatched_by_name.entry(&n.name).or_default().push(i); }
    }
    let mut by_name_a: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i,n) in a.children.iter().enumerate() {
        if !used_a.contains(&i) && !key_value(n).is_some() { by_name_a.entry(&n.name).or_default().push(i); }
    }
    for (name, left) in by_name_a {
        if let Some(right)=unmatched_by_name.get(name) {
            if left.len()==1 && right.len()==1 {
                pairs.push((left[0],right[0])); used_a.insert(left[0]); used_b.insert(right[0]);
            } else {
                change(out,"uncertain",format!("{path}/{name}"),None,None,"Plusieurs éléments sans identifiant unique", Some(&a.children[left[0]]), Some(&b.children[right[0]]));
                let item=out.last_mut().unwrap();
                item.before_candidates=Some(candidates(a,&left));
                item.after_candidates=Some(candidates(b,right));
                used_a.extend(left.iter().copied());
                used_b.extend(right.iter().copied());
            }
        }
    }
    pairs.sort_by_key(|p| p.1);
    if let Some(index)=content_change {
        out[index].content_pairs=Some(pairs.iter().map(|(i,j)|(a.children[*i].source_index,b.children[*j].source_index)).collect());
    }
    // Longest increasing subsequence identifies the siblings whose relative order is unchanged.
    let mut tails: Vec<usize> = Vec::new();
    let mut predecessors = vec![None; pairs.len()];
    for (i,(old,_)) in pairs.iter().enumerate() {
        let pos = tails.partition_point(|&j| pairs[j].0 < *old);
        if pos > 0 { predecessors[i] = Some(tails[pos-1]); }
        if pos == tails.len() { tails.push(i) } else { tails[pos]=i }
    }
    let mut stationary = HashSet::new();
    let mut cur=tails.last().copied();
    while let Some(i)=cur { stationary.insert(i); cur=predecessors[i]; }
    let mut previous_stationary = vec![None; pairs.len()];
    let mut next_stationary = vec![None; pairs.len()];
    let mut last = None;
    for idx in 0..pairs.len() {
        previous_stationary[idx]=last;
        if stationary.contains(&idx) { last=Some(idx); }
    }
    last=None;
    for idx in (0..pairs.len()).rev() {
        next_stationary[idx]=last;
        if stationary.contains(&idx) { last=Some(idx); }
    }
    for (idx,(i,j)) in pairs.iter().enumerate() {
        let n=&a.children[*i];
        let matched_keys = get_keys(n).filter(|keys|keys.iter().all(|k|n.attrs.contains_key(k)));
        let matched_key = matched_keys.as_ref().map(|keys|keys.join(", "));
        let part=if let Some(keys)=matched_keys {
            let conditions=keys.iter().map(|k|format!("@{}={}",k,xpath_literal(&n.attrs[k]))).collect::<Vec<_>>().join(" and ");
            format!("{}[{}]",n.name,conditions)
        } else { format!("{}[{}]",n.name,i+1) };
        let p=format!("{path}/{part}");
        if !stationary.contains(&idx) {
            change(out,"moved",p.clone(),Some((i+1).to_string()),Some((j+1).to_string()),"Position parmi les éléments frères", Some(n), Some(&b.children[*j]));
            let item=out.last_mut().unwrap();
            item.matched_by = matched_key.clone();
            item.before_parent_offset=Some(a.offset);
            item.after_parent_offset=Some(b.offset);
            if let Some(previous)=previous_stationary[idx] {item.before_previous_offset=Some(a.children[pairs[previous].0].offset);}
            if let Some(next)=next_stationary[idx] {item.before_next_offset=Some(a.children[pairs[next].0].offset);}
        }
        compare_nodes(n,&b.children[*j],&p,key,ignore_ws,matched_key.as_deref(),out);
    }
    for (i,n) in a.children.iter().enumerate() {
        if !used_a.contains(&i) {
            change(out,"removed",format!("{path}/{}[{}]",n.name,i+1),Some(n.name.clone()),None,"Élément supprimé ou non associé", Some(n), None);
            let item=out.last_mut().unwrap();
            item.before_parent_offset=Some(a.offset);
            item.after_parent_offset=Some(b.offset);
        }
    }
    for (i,n) in b.children.iter().enumerate() {
        if !used_b.contains(&i) {
            change(out,"added",format!("{path}/{}[{}]",n.name,i+1),None,Some(n.name.clone()),"Élément ajouté ou non associé", None, Some(n));
            let item=out.last_mut().unwrap();
            item.before_parent_offset=Some(a.offset);
            item.after_parent_offset=Some(b.offset);
            let insert_at=pairs.partition_point(|pair|pair.1<i);
            if insert_at>0 {item.before_previous_offset=Some(a.children[pairs[insert_at-1].0].offset);}
            if insert_at<pairs.len() {item.before_next_offset=Some(a.children[pairs[insert_at].0].offset);}
        }
    }
}

// Correlate unmatched elements across already-associated parents only when
// their complete identifier is unique in both entire documents.
fn detect_cross_parent_moves(a:&Node,b:&Node,key:&str,ignore_ws:bool,changes:&mut Vec<Change>) {
    type Identity=(String,Vec<String>,Vec<String>);
    let removed:Vec<usize>=changes.iter().enumerate().filter_map(|(i,c)|(c.kind=="removed").then_some(i)).collect();
    let added:Vec<usize>=changes.iter().enumerate().filter_map(|(i,c)|(c.kind=="added").then_some(i)).collect();
    if removed.is_empty() || added.is_empty() {return}
    let wanted_old:HashSet<usize>=removed.iter().filter_map(|&i|changes[i].before_offset).collect();
    let wanted_new:HashSet<usize>=added.iter().filter_map(|&i|changes[i].after_offset).collect();
    fn nodes<'a>(n:&'a Node,wanted:&HashSet<usize>,out:&mut HashMap<usize,&'a Node>) {
        if wanted.contains(&n.offset) {out.insert(n.offset,n);}
        for child in &n.children {nodes(child,wanted,out);}
    }
    let mut old_nodes=HashMap::new(); let mut new_nodes=HashMap::new();
    nodes(a,&wanted_old,&mut old_nodes);nodes(b,&wanted_new,&mut new_nodes);
    let manual:Vec<String>=key.lines().map(str::trim).filter(|s|!s.is_empty()).map(str::to_string).collect();
    let keysets:Vec<Vec<String>>=if manual.is_empty() {
        ["id","{http://www.w3.org/XML/1998/namespace}id","uuid","code","key"].iter().map(|name|vec![name.to_string()]).collect()
    } else {vec![manual]};
    fn id(n:&Node,keys:&[String])->Option<Identity> {
        let values:Option<Vec<String>>=keys.iter().map(|name|n.attrs.get(name).filter(|value|!value.is_empty()).cloned()).collect();
        Some((n.name.clone(),keys.to_vec(),values?))
    }
    let mut left:HashMap<Identity,Vec<usize>>=HashMap::new();
    let mut right:HashMap<Identity,Vec<usize>>=HashMap::new();
    for &i in &removed {if let Some(n)=changes[i].before_offset.and_then(|o|old_nodes.get(&o)) {
        for keys in &keysets {if let Some(k)=id(n,keys) {left.entry(k).or_default().push(i);}}
    }}
    for &i in &added {if let Some(n)=changes[i].after_offset.and_then(|o|new_nodes.get(&o)) {
        for keys in &keysets {if let Some(k)=id(n,keys) {right.entry(k).or_default().push(i);}}
    }}
    let candidates:HashSet<Identity>=left.keys().filter(|k|right.contains_key(*k)).cloned().collect();
    if candidates.is_empty() {return}
    fn count(n:&Node,keys:&[Vec<String>],candidates:&HashSet<Identity>,counts:&mut HashMap<Identity,usize>) {
        for set in keys {if let Some(k)=id(n,set) {if candidates.contains(&k) {*counts.entry(k).or_default()+=1;}}}
        for child in &n.children {count(child,keys,candidates,counts);}
    }
    let mut old_counts=HashMap::new();let mut new_counts=HashMap::new();
    count(a,&keysets,&candidates,&mut old_counts);count(b,&keysets,&candidates,&mut new_counts);
    // Index every node sharing an ambiguous global identity once, including
    // nodes already paired within their parent. This explains why a change of
    // parent cannot be associated safely.
    let ambiguous:HashSet<Identity>=candidates.iter().filter(|identity|
        old_counts.get(*identity).copied().unwrap_or(0)>1 || new_counts.get(*identity).copied().unwrap_or(0)>1
    ).cloned().collect();
    fn collect_ambiguous(n:&Node,keys:&[Vec<String>],wanted:&HashSet<Identity>,out:&mut HashMap<Identity,Vec<Candidate>>) {
        for set in keys {if let Some(identity)=id(n,set) {if wanted.contains(&identity) {out.entry(identity).or_default().push(candidate(n));}}}
        for child in &n.children {collect_ambiguous(child,keys,wanted,out);}
    }
    let mut all_old_candidates=HashMap::new();let mut all_new_candidates=HashMap::new();
    if !ambiguous.is_empty() {
        collect_ambiguous(a,&keysets,&ambiguous,&mut all_old_candidates);
        collect_ambiguous(b,&keysets,&ambiguous,&mut all_new_candidates);
    }
    let mut replacements:HashMap<usize,Vec<Change>>=HashMap::new();
    let mut consumed=HashSet::new();
    for &old_index in &removed {
        let old=&changes[old_index];
        let Some(old_node)=old.before_offset.and_then(|o|old_nodes.get(&o)).copied() else {continue};
        for keys in &keysets {
            let Some(identity)=id(old_node,keys) else {continue};
            if old_counts.get(&identity)!=Some(&1) || new_counts.get(&identity)!=Some(&1) {continue}
            let Some(new_index)=right.get(&identity).and_then(|v|v.iter().copied().find(|i|!consumed.contains(i))) else {continue};
            let new=&changes[new_index];
            if old.before_parent_offset==new.before_parent_offset {continue}
            let Some(new_node)=new.after_offset.and_then(|o|new_nodes.get(&o)).copied() else {continue};
            let mut list=Vec::new();
            change(&mut list,"moved",old.path.clone(),Some(old.path.clone()),Some(new.path.clone()),"Changement de parent",Some(old_node),Some(new_node));
            let item=list.last_mut().unwrap();
            item.cross_parent=true;
            item.after_path=Some(new.path.clone());
            item.matched_by=Some(keys.join(", "));
            item.before_parent_offset=old.before_parent_offset;
            item.after_parent_offset=new.after_parent_offset;
            item.destination_before_parent_offset=new.before_parent_offset;
            item.source_after_parent_offset=old.after_parent_offset;
            item.before_previous_offset=new.before_previous_offset;
            item.before_next_offset=new.before_next_offset;
            let matched=keys.join(", ");
            compare_nodes(old_node,new_node,&old.path,key,ignore_ws,Some(&matched),&mut list);
            replacements.insert(old_index,list);
            consumed.insert(new_index);
            break;
        }
    }
    // If a shared identifier is not globally unique, retain an explicit
    // ambiguity instead of presenting the candidates as certain add/remove.
    for &old_index in &removed {
        if replacements.contains_key(&old_index) || consumed.contains(&old_index) {continue}
        let old=&changes[old_index];
        let Some(old_node)=old.before_offset.and_then(|o|old_nodes.get(&o)).copied() else {continue};
        for keys in &keysets {
            let Some(identity)=id(old_node,keys) else {continue};
            if !candidates.contains(&identity) || (old_counts.get(&identity)==Some(&1) && new_counts.get(&identity)==Some(&1)) {continue}
            let Some(new_index)=right.get(&identity).and_then(|v|v.iter().copied().find(|i|!consumed.contains(i) && changes[*i].before_parent_offset!=old.before_parent_offset)) else {continue};
            let new=&changes[new_index];
            let Some(new_node)=new.after_offset.and_then(|o|new_nodes.get(&o)).copied() else {continue};
            let mut list=Vec::new();
            change(&mut list,"uncertain",old.path.clone(),Some(old.path.clone()),Some(new.path.clone()),"Identifiant non unique entre parents",Some(old_node),Some(new_node));
            let item=list.last_mut().unwrap();
            item.after_path=Some(new.path.clone());
            item.matched_by=Some(keys.join(", "));
            item.before_candidates=all_old_candidates.remove(&identity);
            item.after_candidates=all_new_candidates.remove(&identity);
            // All unmatched nodes sharing this identity belong to the same
            // unresolved group. Keep any previously established unique match.
            if let Some(indices)=left.get(&identity) {for &i in indices {
                if i!=old_index && !replacements.contains_key(&i) {consumed.insert(i);}
            }}
            if let Some(indices)=right.get(&identity) {for &i in indices {consumed.insert(i);}}
            replacements.insert(old_index,list);
            break;
        }
    }
    if replacements.is_empty() {return}
    let previous=std::mem::take(changes);
    for (index,item) in previous.into_iter().enumerate() {
        if consumed.contains(&index) {continue}
        if let Some(mut list)=replacements.remove(&index) {changes.append(&mut list)} else {changes.push(item)}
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
struct XPathTarget { path: Vec<usize>, attribute: Option<String> }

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
                result.attributes.entry(target.path.clone()).or_default().insert(attribute.clone());
            } else {
                result.elements.insert(target.path.clone());
            }
        }
        result
    }
}
fn apply_exclusions(node: &mut Node, options: &Exclusions, index: &TargetIndex, path: &mut Vec<usize>) {
    node.attrs.retain(|name, _| !options.ignore_attributes.contains(name)
        && !index.attributes.get(path.as_slice()).is_some_and(|attrs| attrs.contains(name)));
    let children = std::mem::take(&mut node.children);
    let mut iter = children.into_iter();
    let mut content = Vec::new();
    let mut child_index = 0;
    for item in std::mem::take(&mut node.content) {
        match item {
            Content::Child => {
                let mut child = iter.next().expect("Un marqueur par élément enfant");
                path.push(child_index);
                child_index += 1;
                if !options.ignore_elements.contains(&child.name) && !index.elements.contains(path.as_slice()) {
                    apply_exclusions(&mut child, options, index, path);
                    node.children.push(child);
                    content.push(Content::Child);
                }
                path.pop();
            }
            Content::Comment(_) if options.ignore_comments => {}
            Content::Text(value) => append_text(&mut content, &value),
            other => content.push(other),
        }
    }
    node.content = content;
}
#[wasm_bindgen]
pub fn compare_xml(before: &str, after: &str, key: &str, ignore_whitespace: bool, exclusions_json: &str) -> Result<String, JsValue> {
    let options: Exclusions = serde_json::from_str(exclusions_json).map_err(|e|JsValue::from_str(&format!("Options invalides : {e}")))?;
    compare_with_options(before,after,key,ignore_whitespace,&options).map_err(|e| JsValue::from_str(&e))
}
#[cfg(test)]
fn compare(before: &str, after: &str, key: &str, ignore_whitespace: bool) -> Result<String, String> {
    compare_with_options(before, after, key, ignore_whitespace, &Exclusions::default())
}
fn compare_with_options(before: &str, after: &str, key: &str, ignore_whitespace: bool, options: &Exclusions) -> Result<String, String> {
    let keys: Vec<&str> = key.lines().map(str::trim).filter(|s| !s.is_empty()).collect();
    if keys.iter().collect::<HashSet<_>>().len() != keys.len() {
        return Err("La clé contient plusieurs fois le même attribut.".into());
    }
    if keys.iter().any(|key| options.ignore_attributes.iter().any(|name|name==key)
        || options.before_targets.iter().chain(&options.after_targets).any(|t|t.attribute.as_deref()==Some(*key))) {
        return Err("L’attribut d’identification est exclu de la comparaison.".into());
    }
    let mut old_doc=parse(before).map_err(|e| format!("Fichier de départ : {e}"))?;
    let mut new_doc=parse(after).map_err(|e| format!("Nouveau fichier : {e}"))?;
    if options.ignore_comments {
        old_doc.prologue.retain(|entry| !matches!(entry.content,Content::Comment(_)));
        old_doc.epilogue.retain(|entry| !matches!(entry.content,Content::Comment(_)));
        new_doc.prologue.retain(|entry| !matches!(entry.content,Content::Comment(_)));
        new_doc.epilogue.retain(|entry| !matches!(entry.content,Content::Comment(_)));
    }
    let a=&mut old_doc.root;
    let b=&mut new_doc.root;
    if options.ignore_elements.contains(&a.name) || options.ignore_elements.contains(&b.name)
        || options.before_targets.iter().chain(&options.after_targets).any(|t|t.path.is_empty() && t.attribute.is_none()) {
        return Err("L’élément racine ne peut pas être exclu.".into());
    }
    if options.ignore_comments || !options.ignore_attributes.is_empty() || !options.ignore_elements.is_empty()
        || !options.before_targets.is_empty() || !options.after_targets.is_empty() {
        apply_exclusions(a, options, &TargetIndex::new(&options.before_targets), &mut Vec::new());
        apply_exclusions(b, options, &TargetIndex::new(&options.after_targets), &mut Vec::new());
    }
    let mut changes=Vec::new();
    fn compare_outside(old:&[Outside],new:&[Outside],path:&str,out:&mut Vec<Change>) {
        if old.iter().map(|x|&x.content).eq(new.iter().map(|x|&x.content)) {return}
        let different=(0..old.len().max(new.len())).find(|&i|old.get(i).map(|x|&x.content)!=new.get(i).map(|x|&x.content)).unwrap();
        let before=if old.is_empty(){None}else{Some(old.iter().map(|x|format!("{:?}",x.content)).collect::<Vec<_>>().join(" | "))};
        let after=if new.is_empty(){None}else{Some(new.iter().map(|x|format!("{:?}",x.content)).collect::<Vec<_>>().join(" | "))};
        change(out,"modified",path.to_string(),before,after,"Commentaire ou instruction hors de la racine",None,None);
        let item=out.last_mut().unwrap();
        item.before_line=old.get(different).map(|x|x.line);
        item.after_line=new.get(different).map(|x|x.line);
        item.before_offset=old.get(different).map(|x|x.offset);
        item.after_offset=new.get(different).map(|x|x.offset);
    }
    let old_type=old_doc.doctype.as_ref(); let new_type=new_doc.doctype.as_ref();
    if old_type.map(|v|&v.content)!=new_type.map(|v|&v.content) {
        change(&mut changes,"modified","/doctype()".into(),old_type.map(|v|format!("{:?}",v.content)),new_type.map(|v|format!("{:?}",v.content)),"Déclaration DOCTYPE",None,None);
        let item=changes.last_mut().unwrap();
        item.before_line=old_type.map(|v|v.line); item.after_line=new_type.map(|v|v.line);
        item.before_offset=old_type.map(|v|v.offset); item.after_offset=new_type.map(|v|v.offset);
    }
    if old_doc.dtd_incomplete || new_doc.dtd_incomplete {
        change(&mut changes,"uncertain","/doctype()".into(),None,None,"DTD externe, entités paramètres ou attributs par défaut non évalués",None,None);
        let item=changes.last_mut().unwrap();
        item.before_line=old_type.map(|v|v.line); item.after_line=new_type.map(|v|v.line);
        item.before_offset=old_type.map(|v|v.offset); item.after_offset=new_type.map(|v|v.offset);
    }
    compare_outside(&old_doc.prologue,&new_doc.prologue,"/prologue()/node()",&mut changes);
    compare_nodes(&old_doc.root,&new_doc.root,&format!("/{}",old_doc.root.name),key,ignore_whitespace,None,&mut changes);
    compare_outside(&old_doc.epilogue,&new_doc.epilogue,"/épilogue()/node()",&mut changes);
    detect_cross_parent_moves(&old_doc.root,&new_doc.root,key,ignore_whitespace,&mut changes);
    fn context(source: &str, offset: usize) -> String {
        let mut lower = offset.saturating_sub(120);
        while !source.is_char_boundary(lower) { lower += 1; }
        let mut upper = (offset + 480).min(source.len());
        while !source.is_char_boundary(upper) { upper -= 1; }
        let before = &source[lower..offset];
        let after = &source[offset..upper];
        let start = before.rfind('\n').map_or(lower, |i| lower + i + 1);
        let end = after.find('\n').map_or(upper, |i| offset + i);
        let prefix = if start == lower && lower > 0 && !source[..lower].ends_with('\n') { "…" } else { "" };
        let suffix = if end == upper && upper < source.len() && !source[upper..].starts_with('\n') { "…" } else { "" };
        format!("{prefix}{}{suffix}", &source[start..end])
    }
    fn gather_positions(node:&Node, path:&mut Vec<usize>, wanted:&HashSet<usize>, out:&mut HashMap<usize,Vec<usize>>) {
        if wanted.contains(&node.offset) { out.insert(node.offset,path.clone()); }
        for child in &node.children {
            path.push(child.source_index);
            gather_positions(child,path,wanted,out);
            path.pop();
        }
    }
    let old_offsets:HashSet<usize>=changes.iter().flat_map(|c|[c.before_offset,c.before_parent_offset,c.before_previous_offset,c.before_next_offset,c.destination_before_parent_offset]).flatten().collect();
    let new_offsets:HashSet<usize>=changes.iter().flat_map(|c|[c.after_offset,c.after_parent_offset,c.source_after_parent_offset]).flatten().collect();
    let mut old_positions=HashMap::new();
    let mut new_positions=HashMap::new();
    gather_positions(&old_doc.root,&mut Vec::new(),&old_offsets,&mut old_positions);
    gather_positions(&new_doc.root,&mut Vec::new(),&new_offsets,&mut new_positions);
    for change in &mut changes {
        change.before_position=change.before_offset.and_then(|i|old_positions.get(&i).cloned());
        change.after_position=change.after_offset.and_then(|i|new_positions.get(&i).cloned());
        change.before_parent_position=change.before_parent_offset.and_then(|i|old_positions.get(&i).cloned());
        change.after_parent_position=change.after_parent_offset.and_then(|i|new_positions.get(&i).cloned());
        change.before_previous_position=change.before_previous_offset.and_then(|i|old_positions.get(&i).cloned());
        change.before_next_position=change.before_next_offset.and_then(|i|old_positions.get(&i).cloned());
        change.destination_before_parent_position=change.destination_before_parent_offset.and_then(|i|old_positions.get(&i).cloned());
        change.source_after_parent_position=change.source_after_parent_offset.and_then(|i|new_positions.get(&i).cloned());
        change.before_context = change.before_offset.map(|i| context(before, i));
        change.after_context = change.after_offset.map(|i| context(after, i));
    }
    serde_json::to_string(&changes).map_err(|e|e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn moved_and_modified() {
        let a=r#"<catalogue><produit id="A" prix="10"/><produit id="B" prix="20"/><produit id="C" prix="30"/></catalogue>"#;
        let b=r#"<catalogue><produit id="B" prix="20"/><produit id="C" prix="30"/><produit id="A" prix="12"/></catalogue>"#;
        let result=compare(a,b,"id",true).unwrap();
        let data: serde_json::Value=serde_json::from_str(&result).unwrap();
        assert_eq!(data.as_array().unwrap().len(),2);
        assert!(result.contains("moved") && result.contains("modified"));
    }
    fn changes(a: &str,b: &str) -> Vec<serde_json::Value> {
        serde_json::from_str(&compare(a,b,"id",true).unwrap()).unwrap()
    }
    #[test] fn namespaces_use_uri_not_prefix() {
        assert!(changes("<a:r xmlns:a='urn:test' a:id='x'/>", "<b:r xmlns:b='urn:test' b:id='x'/>").is_empty());
        assert!(!changes("<a:r xmlns:a='urn:a'/>", "<a:r xmlns:a='urn:b'/>").is_empty());
        assert!(compare("<x:a/>","<x:a/>","id",true).is_err());
    }
    #[test] fn mixed_text_order_and_comments_are_compared() {
        assert!(!changes("<r>ab<x/>cd</r>","<r>a<x/>bcd</r>").is_empty());
        assert!(!changes("<r><!--ancien--></r>","<r><!--nouveau--></r>").is_empty());
        assert!(changes("<r><![CDATA[texte]]></r>","<r>texte</r>").is_empty());
    }
    #[test] fn indentation_and_space_preserve() {
        assert!(changes("<r><x/></r>","<r>\n  <x/>\n</r>").is_empty());
        assert!(!changes("<r xml:space='preserve'><x/></r>","<r xml:space='preserve'> <x/></r>").is_empty());
        assert!(!changes("<r> </r>","<r></r>").is_empty());
    }
    #[test] fn identical_repeated_unkeyed_nodes_are_equal() {
        assert!(changes("<r><x/><x/></r>","<r><x/><x/></r>").is_empty());
    }
    #[test] fn addition_does_not_add_spurious_content_change() {
        let c=changes("<r><x id='a'/></r>","<r><x id='a'/><x id='b'/></r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"added");
    }
    #[test]
    #[ignore = "Mesure locale sur deux documents de 10 Mo"]
    fn benchmark_ten_megabyte_catalogues() {
        let mut a = String::from("<catalogue>\n");
        let mut b = a.clone();
        let mut count = 0usize;
        while a.len() + 150 < 10_000_000 {
            let item = format!("<produit id='{count:07}' prix='00000010' nom='Article de catalogue représentatif'/>\n");
            let changed = if count % 100 == 0 { item.replace("00000010", "00000011") } else { item.clone() };
            a.push_str(&item);
            b.push_str(&changed);
            count += 1;
        }
        let padding = 10_000_000 - a.len() - "</catalogue>".len();
        a.push_str(&" ".repeat(padding));
        b.push_str(&" ".repeat(padding));
        a.push_str("</catalogue>");
        b.push_str("</catalogue>");
        assert_eq!(a.len(),10_000_000);
        assert_eq!(b.len(),10_000_000);
        let start = std::time::Instant::now();
        let result=compare(&a,&b,"id",true).unwrap();
        let elapsed=start.elapsed();
        let result: Vec<serde_json::Value>=serde_json::from_str(&result).unwrap();
        assert_eq!(result.len(),count.div_ceil(100));
        assert!(result.iter().all(|c|c["kind"]=="modified"));
        eprintln!("{} éléments, {} changements, durée native {:?}",count,result.len(),elapsed);
    }
    #[test] fn unkeyed_identical_nodes_are_matched_when_parent_changes() {
        let c=changes("<r><x/><x/></r>","<r>\n <x/>\n <x/>\n <y/>\n</r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"added");
    }
    #[test] fn duplicate_ids_are_uncertain_without_invented_edits() {
        let c=changes("<r><x id='a' v='1'/><x id='a' v='2'/></r>","<r><x id='a' v='3'/><x id='a' v='4'/></r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"uncertain");
    }
    #[test] fn cross_parent_ambiguity_lists_global_identity_candidates() {
        let a="<r><s id='a'><p id='p'/></s><s id='b'/><s id='c'><p id='p'/></s></r>";
        let b="<r><s id='a'/><s id='b'><p id='p'/></s><s id='c'><p id='p'/></s></r>";
        let c=changes(a,b);
        assert_eq!(c.len(),1); assert_eq!(c[0]["kind"],"uncertain");
        assert_eq!(c[0]["before_candidates"].as_array().unwrap().len(),2);
        assert_eq!(c[0]["after_candidates"].as_array().unwrap().len(),2);
        assert!(c[0]["before_candidates"].as_array().unwrap().iter().all(|v|v["preview"].as_str().unwrap().contains("id=\"p\"")));
    }
    #[test] fn cross_parent_duplicate_moves_form_one_unresolved_group() {
        let a="<r><s id='a'><p id='p' v='1'/></s><s id='b'><p id='p' v='2'/></s><s id='c'/><s id='d'/></r>";
        let b="<r><s id='a'/><s id='b'/><s id='c'><p id='p' v='3'/></s><s id='d'><p id='p' v='4'/></s></r>";
        let c=changes(a,b);
        assert_eq!(c.len(),1); assert_eq!(c[0]["kind"],"uncertain");
        assert_eq!(c[0]["before_candidates"].as_array().unwrap().len(),2);
        assert_eq!(c[0]["after_candidates"].as_array().unwrap().len(),2);
    }
    #[test] fn cross_parent_ambiguity_preserves_unique_moves_and_modifications() {
        let a="<r><s id='a'><p id='p' v='1'/><p id='p' v='2'/><p id='u' v='1'/></s><s id='b'/></r>";
        let b="<r><s id='a'/><s id='b'><p id='p' v='3'/><p id='p' v='4'/><p id='u' v='2'/></s></r>";
        let c=changes(a,b);
        assert_eq!(c.iter().filter(|v|v["kind"]=="uncertain").count(),1);
        assert_eq!(c.iter().filter(|v|v["kind"]=="moved").count(),1);
        assert_eq!(c.iter().filter(|v|v["kind"]=="modified").count(),1);
        assert!(c.iter().all(|v|v["kind"]!="added" && v["kind"]!="removed"));
    }
    #[test] fn uncertain_group_includes_all_candidates_without_matching_them() {
        let c=changes("<r>\n<x id='a' v='1'/>\n<x id='a' v='2'/>\n</r>","<r>\n<x id='a' v='3'/>\n<x id='a' v='4'/>\n</r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"uncertain");
        let before=c[0]["before_candidates"].as_array().unwrap();
        let after=c[0]["after_candidates"].as_array().unwrap();
        assert_eq!(before.len(),2); assert_eq!(after.len(),2);
        assert_eq!(before[0]["line"],2); assert_eq!(before[1]["line"],3);
        assert_eq!(before[1]["sibling_position"],2);
        assert!(before[1]["preview"].as_str().unwrap().contains("v=\"2\""));
        assert!(after[0]["preview"].as_str().unwrap().contains("v=\"3\""));
    }
    #[test] fn changed_unkeyed_duplicates_remain_uncertain() {
        let c=changes("<r><x>1</x><x>2</x><x>3</x></r>","<r><x>1</x><x>4</x><x>5</x></r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"uncertain");
    }
    #[test] fn detects_code_key_and_reports_it() {
        let c: Vec<serde_json::Value>=serde_json::from_str(&compare("<r><x code='a' v='1'/><x code='b'/><x code='c'/></r>","<r><x code='b'/><x code='c'/><x code='a' v='2'/></r>","",true).unwrap()).unwrap();
        assert_eq!(c.len(),2);
        assert!(c.iter().all(|v| v["matched_by"]=="code"));
        assert!(c.iter().all(|v| v["path"].as_str().unwrap().contains("@code='a'")));
    }
    #[test] fn automatic_key_rejects_duplicate_values() {
        let c: Vec<serde_json::Value>=serde_json::from_str(&compare("<r><x code='a' v='1'/><x code='a' v='2'/></r>","<r><x code='a' v='3'/><x code='a' v='4'/></r>","",true).unwrap()).unwrap();
        assert!(c.iter().any(|v| v["kind"]=="uncertain"));
        assert!(!c.iter().any(|v| v["kind"]=="moved"));
    }
    #[test] fn exclusions_skip_only_requested_changes() {
        let options=Exclusions {ignore_comments:true,ignore_attributes:vec!["updated".into()],ignore_elements:vec!["audit".into()],..Exclusions::default()};
        let a="<r><x id='a' updated='1' price='10'/><!--a--><audit><hidden/></audit></r>";
        let b="<r><x id='a' updated='2' price='20'/><!--b--><audit>changed</audit></r>";
        let raw=compare_with_options(a,b,"id",true,&options).unwrap();
        let changes:Vec<serde_json::Value>=serde_json::from_str(&raw).unwrap();
        assert_eq!(changes.len(),1);
        assert!(changes[0]["path"].as_str().unwrap().ends_with("/@price"));
    }
    #[test] fn cannot_exclude_matching_key_or_root() {
        let options=Exclusions {ignore_attributes:vec!["id".into()],..Exclusions::default()};
        assert!(compare_with_options("<r/>","<r/>","id",true,&options).is_err());
        let options=Exclusions {ignore_elements:vec!["r".into()],..Exclusions::default()};
        assert!(compare_with_options("<r/>","<r/>","",true,&options).is_err());
    }
    #[test] fn exclusions_match_expanded_names() {
        let options=Exclusions {ignore_attributes:vec!["{urn:x}v".into()],..Exclusions::default()};
        let r=compare_with_options("<r xmlns:p='urn:x' p:v='1'/>","<r xmlns:q='urn:x' q:v='2'/>","",true,&options).unwrap();
        assert_eq!(r,"[]");
    }
    #[test] fn xpath_targets_are_relative_to_each_document() {
        let options=Exclusions {
            before_targets: vec![XPathTarget{path:vec![0],attribute:Some("v".into())}],
            after_targets: vec![XPathTarget{path:vec![1],attribute:Some("v".into())}],
            ..Exclusions::default()
        };
        let raw=compare_with_options("<r><x id='a' v='1'/><x id='b'/></r>","<r><x id='b'/><x id='a' v='2'/></r>","id",true,&options).unwrap();
        let changes:Vec<serde_json::Value>=serde_json::from_str(&raw).unwrap();
        assert_eq!(changes.len(),1);
        assert_eq!(changes[0]["kind"],"moved");
    }
    #[test] fn xpath_cannot_exclude_manual_key_or_root() {
        let opts=Exclusions {before_targets:vec![XPathTarget{path:vec![0],attribute:Some("id".into())}],..Exclusions::default()};
        assert!(compare_with_options("<r><x id='a'/></r>","<r/>","id",true,&opts).is_err());
        let opts=Exclusions {before_targets:vec![XPathTarget{path:vec![],attribute:None}],..Exclusions::default()};
        assert!(compare_with_options("<r/>","<r/>","",true,&opts).is_err());
    }
    #[test] fn composite_key_matches_and_moves() {
        let a="<r><x code='a' shop='1' price='10'/><x code='a' shop='2'/><x code='b' shop='1'/></r>";
        let b="<r><x code='a' shop='2'/><x code='b' shop='1'/><x code='a' shop='1' price='12'/></r>";
        let raw=compare(a,b,"code\nshop",true).unwrap();
        let c:Vec<serde_json::Value>=serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(),2);
        assert!(c.iter().all(|v|v["matched_by"]=="code, shop"));
        assert!(c.iter().all(|v|v["path"].as_str().unwrap().contains("@code='a' and @shop='1'")));
    }
    #[test] fn composite_key_missing_is_uncertain() {
        let raw=compare("<r><x code='a' shop='1'/><x code='b'/></r>","<r><x code='a' shop='1'/><x code='b' shop='2'/></r>","code\nshop",true).unwrap();
        let c:Vec<serde_json::Value>=serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"uncertain");
        assert_eq!(c[0]["detail"],"Clé composée incomplète");
    }
    #[test] fn composite_key_cannot_contain_excluded_component() {
        let opts=Exclusions {ignore_attributes:vec!["shop".into()],..Exclusions::default()};
        assert!(compare_with_options("<r/>","<r/>","code\nshop",true,&opts).is_err());
    }
    #[test] fn xpath_key_literal_quotes_are_escaped() {
        assert_eq!(xpath_literal("a'b"),"\"a'b\"");
        assert_eq!(xpath_literal("a'b\"c"),"concat('a', \"'\", 'b\"c')");
    }
    #[test] fn automatic_key_does_not_relabel_distinct_identifiers() {
        let c:Vec<serde_json::Value>=serde_json::from_str(&compare("<r><x id='a'/></r>","<r><x id='b'/></r>","",true).unwrap()).unwrap();
        assert_eq!(c.len(),2,"{c:?}");
        assert!(c.iter().any(|v|v["kind"]=="added"));
        assert!(c.iter().any(|v|v["kind"]=="removed"));
    }
    #[test] fn detects_swap_between_parents() {
        let a="<r><s id='a'><p id='p'/></s><s id='b'><p id='q'/></s></r>";
        let b="<r><s id='a'><p id='q'/></s><s id='b'><p id='p'/></s></r>";
        let c:Vec<serde_json::Value>=serde_json::from_str(&compare(a,b,"",true).unwrap()).unwrap();
        assert_eq!(c.len(),2,"{c:?}");
        assert!(c.iter().all(|v|v["kind"]=="moved" && v["cross_parent"]==true));
    }
    #[test] fn identifies_cross_parent_move_and_modification() {
        let a="<r><section id='a'><p id='p' v='1'/></section><section id='b'/></r>";
        let b="<r><section id='a'/><section id='b'><p id='p' v='2'/></section></r>";
        let c=changes(a,b);
        assert_eq!(c.len(),2,"{c:?}");
        assert_eq!(c[0]["kind"],"moved");
        assert_eq!(c[0]["detail"],"Changement de parent");
        assert_eq!(c[0]["before_position"],serde_json::json!([0,0]));
        assert_eq!(c[0]["after_position"],serde_json::json!([1,0]));
        assert_eq!(c[0]["destination_before_parent_position"],serde_json::json!([1]));
        assert_eq!(c[1]["kind"],"modified");
        assert!(c[1]["path"].as_str().unwrap().ends_with("/@v"));
    }
    #[test] fn cross_parent_supports_composite_identity() {
        let a="<r><s code='a' shop='1'><p code='x' shop='1' price='5'/></s><s code='b' shop='1'/></r>";
        let b="<r><s code='a' shop='1'/><s code='b' shop='1'><p code='x' shop='1' price='6'/></s></r>";
        let c:Vec<serde_json::Value>=serde_json::from_str(&compare(a,b,"code\nshop",true).unwrap()).unwrap();
        assert_eq!(c.len(),2,"{c:?}");
        assert_eq!(c[0]["detail"],"Changement de parent");
        assert_eq!(c[0]["matched_by"],"code, shop");
        assert!(c[1]["path"].as_str().unwrap().ends_with("/@price"));
    }
    #[test] fn cross_parent_can_use_unique_alternative_key() {
        let a="<r><s id='a'><p id='p' uuid='u1'/></s><s id='b'/><s id='c'><p id='p' uuid='u2'/></s></r>";
        let b="<r><s id='a'/><s id='b'><p id='p' uuid='u1'/></s><s id='c'><p id='p' uuid='u2'/></s></r>";
        let c:Vec<serde_json::Value>=serde_json::from_str(&compare(a,b,"",true).unwrap()).unwrap();
        assert_eq!(c.len(),1,"{c:?}");
        assert_eq!(c[0]["detail"],"Changement de parent");
        assert_eq!(c[0]["matched_by"],"uuid");
    }
    #[test] fn refuses_cross_parent_identity_when_globally_duplicated() {
        let a="<r><s id='a'><p id='p'/></s><s id='b'/><s id='c'><p id='p'/></s></r>";
        let b="<r><s id='a'/><s id='b'><p id='p'/></s><s id='c'><p id='p'/></s></r>";
        let c=changes(a,b);
        assert!(!c.iter().any(|item|item["cross_parent"]==true));
        assert!(c.iter().any(|item|item["kind"]=="uncertain"));
    }
    #[test] fn mixed_content_has_matched_child_positions() {
        let c=changes("<r>avant <x id='a'/> fin</r>","<r>après <x id='a'/> fin</r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["content_pairs"],serde_json::json!([[0,0]]));
    }
    #[test] fn moved_nodes_have_stationary_anchors() {
        let c=changes("<r><x id='a'/><x id='b'/><x id='c'/><x id='d'/></r>","<r><x id='c'/><x id='d'/><x id='a'/><x id='b'/></r>");
        assert_eq!(c.len(),2);
        for item in c {
            assert_eq!(item["kind"],"moved");
            assert_eq!(item["before_parent_position"],serde_json::json!([]));
            assert_eq!(item["after_parent_position"],serde_json::json!([]));
            assert_eq!(item["before_next_position"],serde_json::json!([0]));
        }
    }
    #[test] fn insertion_has_parent_and_neighbor_positions() {
        let c=changes("<r><x id='a'/><x id='c'/></r>","<r><x id='a'/><x id='b'/><x id='c'/></r>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"added");
        assert_eq!(c[0]["before_parent_position"],serde_json::json!([]));
        assert_eq!(c[0]["after_parent_position"],serde_json::json!([]));
        assert_eq!(c[0]["before_previous_position"],serde_json::json!([0]));
        assert_eq!(c[0]["before_next_position"],serde_json::json!([1]));
        assert_eq!(c[0]["after_position"],serde_json::json!([1]));
    }
    #[test] fn removal_has_original_parent_positions() {
        let c=changes("<r><x id='a'/></r>","<r/>");
        assert_eq!(c[0]["kind"],"removed");
        assert_eq!(c[0]["before_parent_position"],serde_json::json!([]));
        assert_eq!(c[0]["after_parent_position"],serde_json::json!([]));
    }
    #[test] fn positions_keep_original_indexes_after_exclusion() {
        let options=Exclusions {ignore_elements:vec!["skip".into()],..Exclusions::default()};
        let raw=compare_with_options("<r><skip/><x id='a' v='1'/></r>","<r><x id='a' v='2'/><skip/></r>","id",true,&options).unwrap();
        let c:Vec<serde_json::Value>=serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["before_position"],serde_json::json!([1]));
        assert_eq!(c[0]["after_position"],serde_json::json!([0]));
    }
    #[test] fn locations_follow_moved_element() {
        let c=changes("<r>\n <x id='a' v='1'/>\n <x id='b'/>\n <x id='c'/>\n</r>","<r>\n <x id='b'/>\n <x id='c'/>\n <x id='a' v='2'/>\n</r>");
        assert_eq!(c.len(), 2);
        for item in c {
            assert_eq!(item["before_line"],2);
            assert_eq!(item["after_line"],4);
            assert!(item["before_context"].as_str().unwrap().contains("v='1'"));
            assert!(item["after_context"].as_str().unwrap().contains("v='2'"));
        }
    }
    #[test] fn invalid_syntax_cannot_be_equal() {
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
        let accepted: Vec<_> = cases.into_iter().filter(|value| parse(value).is_ok()).collect();
        assert!(accepted.is_empty(), "Documents acceptés : {accepted:?}");
    }
    #[test] fn accepted_unicode_and_reserved_namespace() {
        assert!(parse("<résultat xmlns:xml='http://www.w3.org/XML/1998/namespace' xml:lang='fr'>é 🦀 &#x9;</résultat>").is_ok());
    }
    #[test] fn outside_comments_and_instructions_are_compared() {
        let c=changes("<!-- avant -->\n<?work old?>\n<r/>\n<!-- fin -->","<!-- après -->\n<?work old?>\n<r/>\n<!-- fin -->");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["path"],"/prologue()/node()");
        assert_eq!(c[0]["before_line"],1);
        assert_eq!(c[0]["after_line"],1);
        assert_eq!(c[0]["before_position"],serde_json::Value::Null);
        let c=changes("<r/>\n<?go old?>","<r/>\n<?go new?>");
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["path"],"/épilogue()/node()");
        assert_eq!(c[0]["before_line"],2);
    }
    #[test] fn ignored_outside_comments_preserve_instruction_differences() {
        let options=Exclusions {ignore_comments:true,..Exclusions::default()};
        let raw=compare_with_options("<!-- a --><r/><!-- z -->","<!-- b --><r/><!-- y -->","",true,&options).unwrap();
        assert_eq!(raw,"[]");
        let raw=compare_with_options("<!-- a --><?work one?><r/>","<!-- b --><?work two?><r/>","",true,&options).unwrap();
        let c:Vec<serde_json::Value>=serde_json::from_str(&raw).unwrap();
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["path"],"/prologue()/node()");
    }
    #[test] fn accepts_plain_doctype_and_detects_changes() {
        assert_eq!(changes("<!DOCTYPE r><r/>","<!DOCTYPE r><r/>").len(),0);
        let c=changes("<!DOCTYPE r><r/>","<r/>");
        assert_eq!(c.len(),1); assert_eq!(c[0]["path"],"/doctype()");
        assert_eq!(c[0]["detail"],"Déclaration DOCTYPE");
        assert!(compare("<!DOCTYPE x><r/>","<r/>","id",true).is_err());
        let namespaced="<!DOCTYPE p:r><p:r xmlns:p='urn:r'/>";
        assert_eq!(changes(namespaced,namespaced).len(),0);
    }
    #[test] fn external_dtd_is_not_fetched_or_claimed_complete() {
        let x="<!DOCTYPE r SYSTEM 'https://example.invalid/x.dtd'><r/>";
        let c=changes(x,x); assert_eq!(c.len(),1);
        assert_eq!(c[0]["kind"],"uncertain"); assert_eq!(c[0]["path"],"/doctype()");
    }
    #[test] fn internal_text_entities_are_compared_and_bounded() {
        let a="<!DOCTYPE r [<!ENTITY base 'salut'><!ENTITY msg '&base; monde'>]><r a='&msg;'>&msg;</r>";
        let b="<!DOCTYPE r [<!ENTITY base 'salut'><!ENTITY msg '&base; monde'>]><r a='salut monde'>salut monde</r>";
        assert_eq!(changes(a,b).len(),0);
        let invalid_unused="<!DOCTYPE r [<!ENTITY a '&#0;'>]><r/>";
        assert!(compare(invalid_unused,invalid_unused,"",true).is_err());
        let invalid_name="<!DOCTYPE r [<!ENTITY a '&;'>]><r/>";
        assert!(compare(invalid_name,invalid_name,"",true).is_err());
        let recursive="<!DOCTYPE r [<!ENTITY a '&a;'>]><r>&a;</r>";
        assert!(compare(recursive,recursive,"",true).unwrap_err().contains("récursive"));
        let markup="<!DOCTYPE r [<!ENTITY a '<x/>'>]><r>&a;</r>";
        assert!(compare(markup,markup,"",true).unwrap_err().contains("balisage"));
        let parameter="<!DOCTYPE r [<!ENTITY a '%x;'>]><r>&a;</r>";
        assert!(compare(parameter,parameter,"",true).unwrap_err().contains("paramètres"));
        let external="<!DOCTYPE r [<!ENTITY a SYSTEM 'https://example.invalid/x'>]><r>&a;</r>";
        assert!(compare(external,external,"",true).unwrap_err().contains("externe"));
        let expansion=format!("<!DOCTYPE r [<!ENTITY a '{}'>]><r>&a;</r>","x".repeat(1_048_577));
        assert!(compare(&expansion,&expansion,"",true).unwrap_err().contains("volumineuse"));
    }
    #[test] fn default_dtd_attributes_are_reported_incomplete() {
        let harmless="<!DOCTYPE r [<!-- <!ATTLIST r code CDATA 'a'> --><!ENTITY x '<!ATTLIST r code CDATA \"b\">'>]><r/>";
        assert_eq!(changes(harmless,harmless).len(),0);
        let x="<!DOCTYPE r [<!ATTLIST r code CDATA 'a'>]><r/>";
        let c=changes(x,x); assert_eq!(c.len(),1); assert_eq!(c[0]["kind"],"uncertain");
    }
    #[test] fn invalid_xml_is_error() { assert!(compare("<a>","<a/>","id",true).is_err()); }
    #[test] fn change_offsets_are_utf8_byte_positions() {
        let a="<r>é😀<x id='a' v='1'/></r>";
        let b="<r>é😀<x id='a' v='2'/></r>";
        let c=changes(a,b);
        assert_eq!(c.len(),1);
        assert_eq!(c[0]["before_offset"],a.find("<x").unwrap());
        assert_eq!(c[0]["after_offset"],b.find("<x").unwrap());
    }
    #[test] fn insertion_is_not_move() {
        let result=compare("<r><x id='a'/><x id='b'/></r>","<r><x id='z'/><x id='a'/><x id='b'/></r>","id",true).unwrap();
        assert!(result.contains("added")); assert!(!result.contains("moved"));
    }
}
