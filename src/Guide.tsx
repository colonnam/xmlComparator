import { useLanguage } from './Language'

type Copy = [fr:string, en:string]
type Topic = {
  id:string
  title:Copy
  lead:Copy
  steps:Copy[]
  example?:Copy
  note:Copy
}

const topics:Topic[] = [
  {
    id:'start',
    title:['Première comparaison','First comparison'],
    lead:[
      'Quels produits ont changé de prix ? Lequel a simplement changé de place ? Essayez de répondre à ces deux questions avec le catalogue fourni.',
      'Which product changed price? Which item moved? Try answering both questions with the sample catalog.'
    ],
    steps:[
      ['Choisissez « Charger un exemple » puis « Comparer les fichiers ». L’exemple remplace les deux entrées. Enregistrez d’abord tout texte que vous souhaitez conserver.',
       'Choose “Load example”, then “Compare files”. The example replaces both inputs. Save any text you want to keep first.'],
      ['Le produit A passe de la première à la dernière position. Son prix passe de 10 à 12. Avec les réglages par défaut, le comparateur trouve deux opérations sur le même élément.',
       'Product A moves from first to last and its price changes from 10 to 12. With the default settings, the comparison finds two operations on one element.'],
      ['Pour vos propres documents, placez l’original à gauche et la nouvelle version à droite. Déposez un fichier, choisissez-le sur votre appareil ou collez son XML dans la zone correspondante.',
       'For your own documents, put the original on the left and the new version on the right. Drop or choose a file, or paste its XML into the corresponding field.']
    ],
    note:['Utilisez du XML 1.0 encodé en UTF-8. Le comparateur vérifie la syntaxe. Si une balise est mal fermée, corrigez le fichier indiqué avant de relancer.',
      'Use XML 1.0 encoded in UTF-8. The comparator checks syntax. If a closing tag is missing, fix the indicated file before comparing again.']
  },
  {
    id:'matching',
    title:['Identifiants et clés','Identifiers and keys'],
    lead:['Pour reconnaître un élément déplacé, choisissez une valeur qui reste stable entre les deux versions.',
      'To recognize an item after it moves, choose a value that stays the same across versions.'],
    steps:[
      ['En mode automatique, le comparateur recherche id, xml:id, uuid, code ou key. L’attribut doit être renseigné et unique parmi les éléments frères de même nom dans chaque version.',
       'Automatic matching looks for id, xml:id, uuid, code or key. The attribute must be populated and unique among siblings of the same name in each version.'],
      ['Si un code existe dans plusieurs pays, choisissez « Attribut personnalisé ». Saisissez code puis pays sur deux lignes. La paire identifie chaque tarif. Gardez le prix en dehors de la clé pour repérer les changements de prix.',
       'If the same code is used in several countries, choose “Custom attribute”. Enter code and country on separate lines. The pair identifies each rate. Keep price out of the key so price changes remain visible.'],
      ['Si plusieurs éléments conviennent, ouvrez « À vérifier ». Sélectionnez un candidat pour voir sa ligne, sa position et son aperçu. Corrigez la clé avant de fusionner.',
       'When several items could match, open “Needs review”. Select a candidate to see its line, position and preview. Adjust the key before merging.']
    ],
    example:['<tarif code="A" pays="FR" prix="12"/>\n<tarif code="A" pays="BE" prix="14"/>',
      '<rate code="A" country="FR" price="12"/>\n<rate code="A" country="BE" price="14"/>'],
    note:['Pour un changement de parent, les deux parents doivent déjà être associés et l’identifiant doit être unique dans chaque document.',
      'To detect a change of parent, the parents must already be matched and the identifier must be unique in each document.']
  },
  {
    id:'rules',
    title:['Exclusions et profils','Exclusions and profiles'],
    lead:['Écartez les horodatages et journaux techniques pour vous concentrer sur les données utiles.',
      'Exclude timestamps and audit records to focus on the data that matters.'],
    steps:[
      ['« Ignorer l’indentation » écarte les espaces de mise en page entre éléments. Les espaces significatifs, notamment sous xml:space="preserve", restent pris en compte. Les commentaires ont leur propre option.',
       '“Ignore indentation” skips layout whitespace between elements. Significant spaces, including those under xml:space="preserve", still count. Comments have a separate option.'],
      ['Dans les règles d’exclusion, entrez un nom par ligne. Utilisez {URI}nom pour un nom qualifié. Pour cibler un emplacement précis, utilisez XPath. L’exemple ci-dessous ignore les attributs timestamp et les éléments audit.',
       'Enter one name per line in the exclusion rules. Use {URI}name for a qualified name. Use XPath to target a specific location. The expression below ignores timestamp attributes and audit elements.'],
      ['Lancez l’aperçu XPath et comparez les deux nombres de nœuds. La règle doit sélectionner des éléments ou attributs. La racine et les attributs de la clé manuelle sont protégés.',
       'Run the XPath preview and check the node count on each side. The rule must select elements or attributes. The root and manual key attributes are protected.'],
      ['Nommez le profil et enregistrez-le pour réutiliser les réglages dans ce navigateur. Enregistrer sous un nom existant remplace le profil. Pour le retirer, chargez-le puis choisissez « Supprimer ».',
       'Name and save a profile to reuse its settings in this browser. Saving under an existing name replaces that profile. To remove it, load it and choose “Delete”.']
    ],
    example:['//@timestamp | //audit','//@timestamp | //audit'],
    note:['Un résultat sans différence vaut pour les règles actives. Enlevez les exclusions et comparez à nouveau pour contrôler le document complet.',
      'A result with no differences applies to the active rules. Remove the exclusions and compare again to check the full document.']
  },
  {
    id:'results',
    title:['Lire les différences','Reading differences'],
    lead:['Les compteurs distinguent les éléments concernés, les opérations et les associations à vérifier.',
      'The summary distinguishes affected elements, individual operations and matches that need review.'],
    steps:[
      ['Un ajout existe uniquement dans la nouvelle version. Une suppression existe uniquement dans l’original. Une modification change une valeur ou un contenu. Un déplacement change une position ou un parent.',
       'An addition exists only in the new version. A removal exists only in the original. A change affects a value or content. A move changes an item’s position or parent.'],
      ['Le chemin ci-dessous désigne le prix du produit A. « Absent » indique que la valeur manque de ce côté. « Chaîne vide » signifie que la valeur est présente mais vide.',
       'The path below selects the price of product A. “Missing” means there is no value on that side. “Empty string” means a value exists but contains no characters.'],
      ['La vue côte à côte montre 40 lignes à la fois. La vue unifiée réunit les valeurs avant et après par groupes de 50 différences. L’arborescence regroupe les chemins par branche.',
       'Side by side shows 40 lines at a time. Unified view lists before and after values in pages of 50 differences. The tree groups paths by branch.'],
      ['Cliquez sur un compteur pour filtrer, puis cliquez à nouveau pour retirer le filtre. Alt + ↓ et Alt + ↑ changent la sélection. « Voir le premier écart » rétablit la vue côte à côte au début.',
       'Click a count to filter and click it again to clear the filter. Alt + ↓ and Alt + ↑ move between differences. “Go to first difference” returns to the first result in side-by-side view.']
    ],
    example:["/catalogue/produit[@id='A']/@prix","/catalog/product[@id='A']/@price"],
    note:['Une comparaison incomplète peut contenir des changements à confirmer. Vérifiez le message sur la DTD avant de conclure que les fichiers sont équivalents.',
      'An incomplete comparison may contain provisional changes. Read the DTD warning before concluding that the documents are equivalent.']
  },
  {
    id:'xpath',
    title:['XPath et formatage','XPath and formatting'],
    lead:['Interrogez un seul document pour retrouver un attribut ou examiner une branche avant de comparer.',
      'Search one document to find an attribute or inspect a branch before comparing.'],
    steps:[
      ['Ouvrez « Recherche XPath et formatage », sélectionnez le document et saisissez une expression XPath 3.1 qui renvoie des nœuds. Sur le catalogue fourni, la requête ci-dessous trouve le prix du produit A.',
       'Open “XPath search and formatting”, choose a document and enter an XPath 3.1 expression that returns nodes. On the sample catalog, the query below finds the price of product A.'],
      ['Les préfixes sont résolus depuis la racine du document. La recherche montre les 100 premiers nœuds avec leur chemin et un aperçu. Ajoutez un prédicat pour affiner la sélection.',
       'Prefixes are resolved at the document root. Search shows the first 100 nodes with their paths and previews. Add a predicate to narrow the results.'],
      ['« Formater le XML » crée un aperçu indenté. Relisez-le avant de choisir « Utiliser ce XML », qui remplace l’entrée sélectionnée. Le fichier sur disque reste intact.',
       '“Format XML” creates an indented preview. Review it before choosing “Use this XML”, which replaces the selected input. The file on disk is unchanged.']
    ],
    example:["//produit[@id='A']/@prix","//product[@id='A']/@price"],
    note:['La recherche accepte les nœuds texte. Une exclusion XPath doit viser un élément ou un attribut. Le formatage peut modifier les espaces entre éléments.',
      'Search accepts text nodes. XPath exclusions require an element or attribute. Formatting can change whitespace between elements.']
  },
  {
    id:'merge',
    title:['Fusion sélective','Selective merge'],
    lead:['Reprenez uniquement les changements souhaités dans une copie de la version de départ.',
      'Apply only the changes you want to a copy of the original version.'],
    steps:[
      ['Après la comparaison, ouvrez « Fusionner des différences ». Dans le catalogue fourni, cochez seulement la modification de prix. Laissez le déplacement décoché.',
       'After comparing, open “Merge differences”. In the sample catalog, select only the price change. Leave the move unchecked.'],
      ['Prévisualisez la fusion. Le produit A doit rester en première position avec un prix de 12. Vérifiez la copie et téléchargez-la pour la conserver.',
       'Preview the merge. Product A should still be first, with a price of 12. Check the copy and download it to keep it.'],
      ['« Utiliser comme nouvelle version » remplace l’entrée de droite par la copie. Comparez à nouveau pour vérifier exactement ce qui a changé par rapport à l’original.',
       '“Use as new version” replaces the right input with the copy. Compare again to see exactly what changed relative to the original.']
    ],
    note:['Si la fusion est refusée, examinez les clés, les exclusions et les déplacements liés. Un repère ambigu, un contenu mixte réordonné ou la perte possible d’un élément exclu peuvent empêcher la fusion.',
      'If a merge is refused, check the keys, exclusions and related moves. Ambiguous positions, reordered mixed content or the possible loss of an excluded element can block a merge.']
  },
  {
    id:'validation',
    title:['Validation XSD et DOCTYPE','XSD validation and DOCTYPE'],
    lead:['Deux documents identiques peuvent tous les deux enfreindre un schéma. Validez chaque version séparément si sa conformité est importante.',
      'Two identical documents can both violate a schema. Validate each version separately when conformance matters.'],
    steps:[
      ['Ouvrez « Validation XSD », choisissez la version et le schéma principal XSD 1.0, puis lancez la validation. En cas d’erreur, repérez le fichier et la ligne indiqués.',
       'Open “XSD validation”, choose a version and the main XSD 1.0 schema, then validate. If validation fails, check the reported file and line.'],
      ['Pour les imports et inclusions, ajoutez les fichiers complémentaires ou leur dossier. Si le schéma principal est dans un sous-dossier, incluez-le dans le dossier sélectionné pour résoudre les chemins relatifs.',
       'For imports and includes, add the supporting files or their folder. If the main schema is nested, include it in the selected folder to resolve relative paths.'],
      ['Le comparateur lit les déclarations DOCTYPE et les entités textuelles internes dans des limites de taille et de profondeur. Il ne télécharge aucune DTD externe. Si la DTD reste partiellement évaluée, le résultat est signalé comme incomplet et XPath est indisponible.',
       'The comparator reads DOCTYPE declarations and internal text entities within size and depth limits. It never downloads external DTDs. If a DTD is only partially evaluated, results are marked incomplete and XPath is unavailable.']
    ],
    example:['<!DOCTYPE catalogue>\n<catalogue/>','<!DOCTYPE catalog>\n<catalog/>'],
    note:['La présence d’un DOCTYPE désactive le formatage, la fusion et la validation XSD. La comparaison reste disponible pour les déclarations prises en charge.',
      'A DOCTYPE disables formatting, merging and XSD validation. Comparison is available for supported declarations.']
  },
  {
    id:'folders',
    title:['Comparaison de dossiers','Comparing folders'],
    lead:['Repérez les fichiers ajoutés, supprimés ou modifiés entre deux livraisons.',
      'Find files added, removed or changed between two releases.'],
    steps:[
      ['Choisissez « Comparer des dossiers » et sélectionnez les deux dossiers racines. Le navigateur peut demander votre accord pour lire les fichiers du dossier.',
       'Choose “Folder comparison” and select both root folders. Your browser may ask permission to read the files in each folder.'],
      ['Les fichiers .xml sont associés par leur chemin relatif, sous-dossiers compris. Les deux fichiers ci-dessous forment une paire. Un changement de nom apparaît comme une suppression et un ajout.',
       'Files ending in .xml are matched by relative path, including subfolders. The two files below form a pair. Renaming a file appears as a removal and an addition.'],
      ['Vérifiez la clé et les exclusions avant de lancer la comparaison des dossiers. Ouvrez ensuite une paire pour examiner ses écarts dans le comparateur.',
       'Check the key and exclusions before starting the folder comparison. Open a matched pair to inspect its differences in the comparator.']
    ],
    example:['avant/fr/prix.xml\naprès/fr/prix.xml','before/en/prices.xml\nafter/en/prices.xml'],
    note:['Les statuts « À vérifier », « Incomplet » et « Erreur » demandent une relecture. Une erreur sur une paire ne bloque pas les autres fichiers.',
      'Review files marked “Needs review”, “Incomplete” or “Error”. An error in one pair does not stop the remaining comparisons.']
  },
  {
    id:'exports',
    title:['Rapports et confidentialité','Reports and privacy'],
    lead:['Choisissez un format de rapport en fonction de son destinataire et vérifiez les données qu’il contiendra.',
      'Choose a report format for your audience and check what data it will contain.'],
    steps:[
      ['Le rapport HTML se lit dans un navigateur et suit la langue du site. Les exports JSON et XML conservent le même format dans les deux langues pour vos outils de traitement.',
       'The HTML report opens in a browser and follows the site language. JSON and XML exports keep the same fields and values in both languages for automated processing.'],
      ['Les exports portent sur la comparaison complète, même lorsqu’un filtre masque certaines opérations à l’écran. Cochez « Sans extraits source » pour retirer le contexte des lignes et les aperçus des candidats.',
       'Exports cover the full comparison, even when a filter hides operations on screen. Select “Omit source snippets” to remove line context and candidate previews.'],
      ['Les fichiers sont analysés sur votre appareil par le moteur Rust compilé en WebAssembly. Le navigateur conserve la langue et les profils enregistrés. Téléchargez les copies dont vous avez besoin avant de recharger la page.',
       'Your browser processes files locally using a Rust engine compiled to WebAssembly. It remembers your language and saved profiles. Download any copies you need before reloading the page.'],
      ['Les tests de référence utilisent deux fichiers de 10 Mo. Le temps et la mémoire dépendent aussi du nombre d’éléments et de différences. Vous pouvez annuler une comparaison en cours puis la relancer.',
       'Reference tests use two 10 MB files. Time and memory also depend on the number of elements and differences. You can cancel a comparison in progress and start again.']
    ],
    note:['Les exclusions ne garantissent pas l’anonymat du rapport. Même sans extraits, vérifiez les valeurs, les chemins et les règles XPath avant tout partage.',
      'Exclusions do not anonymize the report. Even without snippets, review values, paths and XPath rules before sharing.']
  }
]

export function Guide({topic}:{topic:string}) {
  const {en,t}=useLanguage()
  const read=(copy:Copy)=>copy[en?1:0]
  const index=Math.max(0,topics.findIndex(item=>item.id===topic))
  const current=topics[index]
  const link=(item:Topic)=>'#guide'+(item.id==='start'?'':'/'+item.id)
  const next=topics[index+1]
  return <div className="guide">
    <div className="guide-heading">
      <span className="eyebrow">XMLCOMPARATOR / {en?'GUIDE':'MODE D’EMPLOI'}</span>
      <h1>{t('Guide des fonctionnalités')}<span>.</span></h1>
    </div>
    <div className="guide-layout">
      <nav aria-label={en?'Guide contents':'Sommaire du guide'}>
        {topics.map((item,i)=><a key={item.id} href={link(item)} aria-current={i===index?'page':undefined}>
          <span>{String(i+1).padStart(2,'0')}</span>{read(item.title)}
        </a>)}
      </nav>
      <label className="guide-select">{en?'Topic':'Rubrique'}
        <select value={current.id} onChange={event=>{ location.hash='guide/'+event.currentTarget.value }}>
          {topics.map((item,i)=><option value={item.id} key={item.id}>{i+1}. {read(item.title)}</option>)}
        </select>
      </label>
      <article aria-labelledby={'topic-'+current.id}>
        <h2 tabIndex={-1} id={'topic-'+current.id}>{read(current.title)}</h2>
        <p className="guide-lead">{read(current.lead)}</p>
        {current.id==='start' && <div className="guide-example">
          {[t('Version de départ'),t('Nouvelle version')].map((label,i)=>
            <div key={label}><strong>{label}</strong>
              <code>{en?'<product id="A" price="':'<produit id="A" prix="'}<mark>{i?'12':'10'}</mark>{'"/>'}</code>
              <small>{en?(i?'Last item':'First item'):(i?'Dernier élément':'Premier élément')}</small>
            </div>)}
        </div>}
        {current.example && <pre><code>{read(current.example)}</code></pre>}
        <ol>{current.steps.map((step,i)=><li key={i}>{read(step)}</li>)}</ol>
        <aside><strong>{en?'Good to know':'À retenir'}</strong>{read(current.note)}</aside>
        <div className="guide-actions">
          <a href="#compare">← {t('Retour au comparateur')}</a>
          {next && <a href={link(next)}>{read(next.title)} →</a>}
        </div>
      </article>
    </div>
  </div>
}
