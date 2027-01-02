# xmlComparator

Application disponible sur [xmlComparator](https://xmlcomparator.github.io/). Le moteur Rust s'exécute dans un Web Worker grâce à WebAssembly et les fichiers restent dans le navigateur.

[English version](https://xmlcomparator.github.io/?lang=en) · [Guide en français](https://xmlcomparator.github.io/?lang=fr#guide) · [English feature guide](https://xmlcomparator.github.io/?lang=en#guide)

Utilisez **FR / EN** pour changer de langue sans perdre la comparaison. Le français est la langue initiale. Le navigateur mémorise le choix sur cet appareil. Un lien avec `?lang=fr` ou `?lang=en` permet d’ouvrir directement la langue souhaitée. Le guide comporte neuf rubriques, chacune avec une adresse partageable, par exemple [la fusion sélective](https://xmlcomparator.github.io/?lang=fr#guide/merge). Revenir au comparateur dans le même onglet conserve les documents en mémoire. Un rechargement efface la saisie.

Le rapport HTML suit la langue affichée. Les rapports JSON et XML conservent leurs champs et valeurs d’origine dans les deux langues. Le test `npm run test:language` vérifie le changement de langue, la navigation dans le guide, les rapports et la conservation des données sur la version compilée servie localement.

## Démarrer

Installer Node.js, Rust, la cible `wasm32-unknown-unknown` et `wasm-bindgen-cli` en version 0.2.131.

```sh
npm ci
cargo test --manifest-path wasm/Cargo.toml
cargo build --manifest-path wasm/Cargo.toml --release --target wasm32-unknown-unknown
wasm-bindgen wasm/target/wasm32-unknown-unknown/release/xml_comparator.wasm --target web --out-dir wasm/pkg
npm run dev
```

Construire le site avec `npm run build`.

## État actuel

Version web initiale. Les déplacements et changements d'attributs sont détectés sur les éléments identifiés automatiquement ou par l'attribut configuré. En mode automatique, les noms reconnus sont id, xml:id, uuid, code et key, lorsqu'ils sont présents et uniques dans chaque groupe comparé. Les associations ambiguës donnent lieu à un avertissement.

Les espaces de noms, commentaires et contenus mixtes bénéficient de premiers tests ciblés. L'association automatique avancée, les cas XML complexes et le navigateur Safari nécessitent encore des travaux et des vérifications. Le résultat ne doit pas servir à certifier l'égalité de documents complexes. Consulter PLAN.md pour la feuille de route complète.

## Tests dans le navigateur

Compiler le module WebAssembly et le site comme indiqué ci-dessus, puis démarrer `npm run preview -- --host 127.0.0.1`. Dans un second terminal, installer un navigateur avec `npx playwright install chromium`, puis lancer `npm run test:browser` ou `npm run benchmark:browser`. Pour utiliser une installation locale, définir la variable `CHROME_PATH` avec le chemin de son exécutable. `BASE_URL` permet de changer l'adresse du site testé. Pour Firefox ou WebKit, installer le moteur Playwright correspondant et définir `BROWSER=firefox` ou `BROWSER=webkit`. WebKit automatisé ne remplace pas un test de Safari.

`npm run test:review` rejoue les régressions de fusion, d’exclusion XPath, de réouverture des entrées et d’export XML. Il contrôle aussi la concordance entre les dossiers, le détail et les rapports JSON, XML et HTML. Lors de la fusion, les ajouts respectent les commentaires et instructions de traitement. Si ces repères sont incompatibles, la copie est refusée. Exclure un attribut d’un parent laisse ses descendants fusionnables si leur propre contenu est autorisé.

La fusion ordonne ensemble les ajouts et les changements de parent. Elle conserve les éléments exclus de la version de départ. Seuls les groupes exclus de même nom et de même effectif des deux côtés servent de repères. Un ajout indépendant reste possible. Si une opération risque de dupliquer ou de supprimer un frère exclu par XPath, le message de conflit indique la version et la position du candidat. Vérifier les documents sans cette règle avant de reprendre la fusion. Si une sélection partielle change les nœuds visés par une exclusion XPath, la prévisualisation est refusée. Lorsque les commentaires sont ignorés, ceux de départ sont conservés et les commentaires différents de la cible ne bloquent plus un ajout indépendant.

La comparaison de `xsi:type` utilise le nom local du type et l’URI liée à son préfixe. Un changement de préfixe seul ne crée donc pas d’écart. Le rapport affiche le type qualifié sous la forme `{URI}nom`. La fusion rétablit les déclarations nécessaires, choisit au besoin un préfixe disponible et relit les types après écriture. Si leur sens ne peut pas être conservé, la fusion est refusée. Ce traitement concerne `xsi:type` uniquement. Quand la version de départ utilise un préfixe non déclaré pour `xsi:type`, la fusion peut le réparer si le changement est sélectionné et si la cible définit ce préfixe. La fusion inverse vers un type non résolu est refusée. La validation XSD reste une opération séparée.

Avec `xml:space="preserve"` ou lorsque « Ignorer l’indentation » est décoché, la position des espaces entre les éléments compte. Dans les attributs, les tabulations et retours à la ligne littéraux deviennent des espaces, tandis que les références de caractères comme `&#9;` conservent leur valeur. Une permutation entre frères conserve la position des espaces entre les éléments. En mode strict, les insertions respectent le côté de l’espace demandé. Un changement des espaces non sélectionné reste de côté. Si l’indentation est ignorée, supprimer ou exclure le dernier enfant ne transforme pas son indentation en texte. Les espaces d’une feuille qui contenait uniquement du texte restent significatifs. Le formatage et la fusion écrivent les retours chariot du texte sous la forme `&#13;` afin de préserver leur valeur à la relecture.

Le benchmark fabrique deux documents synthétiques de 10 000 000 octets, isole le premier passage puis compare cinq fois les fichiers et vérifie chaque différence dans l'export JSON. `npm run benchmark:unkeyed` mesure aussi 10 000 à 80 000 enfants sans clé et un cas à clés uniques, et `npm run benchmark:composite-keys` mesure une clé composée sur 40 000 enfants; chaque cas utilise deux fichiers de 10 Mo. Les chiffres obtenus dépendent du matériel et de la structure XML. Les résultats d'une mesure locale et son périmètre figurent dans [benchmarks/RESULTATS.md](benchmarks/RESULTATS.md).

Les résultats peuvent être exportés en JSON, XML ou HTML. Le rapport HTML distingue les retours chariot (CR) des sauts de ligne (LF) dans les valeurs et préserve ces caractères à la relecture. Les profils enregistrent seulement les réglages de comparaison dans le stockage local du navigateur. Les documents ne font pas partie des profils. La version actuelle accepte les fichiers encodés en UTF-8 et signale les autres encodages.

Les résultats disposent d'une vue côte à côte, d'une liste unifiée paginée et d'une arborescence des chemins contenant des différences. La sélection est partagée entre ces vues. « Voir le premier écart » recharge les deux extraits même après une pagination manuelle. Les raccourcis Alt + flèche haut et Alt + flèche bas permettent de naviguer dans les différences filtrées. La vue arborescente représente les différences détectées et leurs chemins, elle ne présente pas les branches inchangées. Dans les panneaux source, une longue ligne est abrégée autour de l’élément correspondant à la différence sélectionnée. Les changements conservent leur chemin d’origine dans `path` et peuvent porter un `after_path` de destination. Les noms qualifiés utilisent la notation XPath `Q{URI}nom`. Sous une racine avec un espace de noms par défaut, `Q{}nom` désigne explicitement un élément sans espace de noms. Les clés contenant des retours chariot, sauts de ligne ou tabulations utilisent `codepoints-to-string()` pour rester utilisables dans les champs XPath. Les offsets existants restent relatifs au texte décodé; les fichiers exportés ont aussi des positions brutes en octets UTF-8, BOM initial inclus. Le texte collé n’a pas d’offset de fichier. Le contrôle des longues lignes, offsets et caractères Unicode se lance avec `npm run test:long-lines` après compilation.

Le détail, la vue unifiée et le rapport HTML distinguent les mentions en italique *Absent* et *Chaîne vide* des valeurs littérales comme `—`. Les exports JSON, XML et HTML contiennent par défaut des extraits source autour des différences. L’option « Sans extraits source » retire ces contextes et les aperçus des candidats. Les exclusions ne masquent pas les extraits par défaut; même sans extraits, chemins, valeurs comparées et règles peuvent contenir des données sensibles.

La comparaison de dossiers parcourt récursivement les fichiers XML et les associe par chemin relatif. Les réglages de la comparaison individuelle s'appliquent aux dossiers. La liste distingue les fichiers identiques, modifiés, ajoutés, supprimés, à vérifier ou en erreur. Une paire peut être ouverte pour voir son détail. Cette fonction utilise la sélection de dossiers du navigateur. Elle a été testée automatiquement dans Chromium, Firefox et WebKit. Safari reste à valider.

Le test de dossiers se lance avec `npm run test:directories` pendant que la version compilée est servie localement.

Avant comparaison, une analyse syntaxique XML 1.0 détecte notamment les noms invalides, les déclarations incorrectes et les caractères interdits. Les déclarations DOCTYPE sont comparées et les entités internes textuelles sont résolues avec des limites de taille et de profondeur. Les ressources et entités externes ne sont jamais chargées. Une DTD externe ou une déclaration d’attributs par défaut rend le résultat incomplet et est signalée. Les entités paramètres ne sont pas évaluées et leur utilisation peut produire une erreur explicite. Un chevron `>` entre guillemets dans une valeur d’entité reste du texte. Une entité référencée contenant du balisage produit une erreur explicite, y compris si ce balisage est construit avec des références numériques. Pour préserver la DTD, la fusion, le formatage et la validation XSD restent indisponibles pour les documents contenant un DOCTYPE. Les fins de ligne littérales du DOCTYPE sont normalisées avant comparaison. Une entité vide et une section CDATA vide ne créent aucun nœud texte. L’ordre des commentaires et des instructions par rapport au DOCTYPE est pris en compte quand il figure dans les deux fichiers. Les commentaires et instructions de traitement situés avant ou après la racine sont comparés, et l’option d’exclusion des commentaires s’applique également à eux. Le test se lance avec `npm run test:doctype` et la mesure sur 10 Mo avec `npm run benchmark:doctype`.

La recherche XPath 3.1 sélectionne des nœuds dans l'un des documents. Les préfixes sont résolus à partir de la racine du document. Le texte et les sections CDATA contiguës forment un seul texte XPath. Les sections vides ne créent aucun résultat supplémentaire. La liste affiche les 100 premiers résultats au maximum. Le formatage est proposé dans une zone de prévisualisation et peut ensuite être utilisé comme document de comparaison. Il conserve les contenus mixtes et `xml:space`, mais peut modifier les espaces entre éléments. Ces opérations s'exécutent localement dans un worker séparé. Une expression XPath peut également sélectionner les éléments ou attributs à exclure de la comparaison.

Le test de ces fonctions se lance avec `npm run test:xml-tools` lorsque le site compilé est servi localement.

Les règles d'exclusion permettent d'ignorer les commentaires et de nommer des attributs ou éléments, un par ligne. Pour un nom appartenant à un espace de noms, utiliser `{URI}nom`. Ces règles sont appliquées à la comparaison des fichiers et des dossiers et enregistrées dans les profils. Exclure un identifiant peut changer les associations. L'exclusion de l'attribut d'identification manuel et celle d'une racine sont refusées. L'aperçu XPath compte les nœuds sélectionnés dans chaque version avant la comparaison. Les nœuds enfants d'un élément sélectionné peuvent aussi être comptés individuellement. La fusion sélective accepte une exclusion XPath si elle ne touche pas la branche copiée ou supprimée; elle refuse la copie quand cela ferait perdre des données exclues.

Le test de ces règles se lance avec `npm run test:exclusions` lorsque le site compilé est servi localement.

Les exclusions XPath s'exécutent localement et utilisent le même moteur de recherche XPath que l'outil de recherche. Elles acceptent les sélections d'éléments et d'attributs. Les sélections de texte, de la racine ou de la clé manuelle produisent une erreur explicite. Le test se lance avec `npm run test:xpath-exclusions`. Une mesure exploratoire sur 10 Mo se lance avec `npm run benchmark:xpath`.

Une clé manuelle peut contenir plusieurs attributs, un nom par ligne. Leurs valeurs combinées identifient chaque élément parmi ses frères. Une clé partiellement absente est signalée comme ambiguë lorsque plusieurs associations restent possibles. Chaque composante est protégée contre les exclusions. Cette règle s'applique aussi aux dossiers et peut être enregistrée dans un profil. Le test se lance avec `npm run test:composite-keys`.

La validation XSD utilise localement libxml2 compilé en WebAssembly. Choisir le schéma principal et, pour ses `xs:include`, `xs:import` ou `xs:redefine`, les fichiers complémentaires ou leur dossier. Pour un schéma principal en sous-dossier, inclure ce fichier dans le dossier fourni. Le nom et le contenu du fichier permettent de retrouver son chemin relatif. En cas de copies identiques à plusieurs emplacements, choisir un dossier plus précis. Si le principal est fourni séparément et absent du dossier, les références partent de la racine du dossier. Une dépendance manquante, une référence réseau ou un import sans `schemaLocation` interrompt la validation et ne donne pas de résultat « valide ». Le validateur cible XSD 1.0. Les schémas XSD 1.1 ne sont pas garantis. La mémoire de son moteur est limitée à 512 Mio. Le traitement peut être annulé.

Le test de validation se lance avec `npm run test:xsd` lorsque le site compilé est servi localement.

La fusion sélective permet de reprendre dans une copie les changements d'attributs, le contenu des éléments dont les enfants restent associés dans le même ordre, ainsi que des ajouts, suppressions et déplacements d'éléments. Certains déplacements entre parents associés sont également fusionnables. Elle vérifie les valeurs et les positions avant d'écrire la copie, signale les associations ambiguës et conserve les fichiers d'origine. Les déplacements entre parents qui ne peuvent pas être associés de manière fiable restent indisponibles. Une modification de contenu mixte est refusée si ses éléments enfants ont été ajoutés, supprimés, déplacés ou restent ambigus. Les ajouts ou suppressions dans un parent contenant du texte significatif sont refusés. Une insertion sans repère fiable ou dont les repères sont inversés est également refusée. Lorsqu'il reste des commentaires ignorés, la fusion du contenu concerné est bloquée. La copie peut être téléchargée ou utilisée comme nouvelle version, puis validée avec un XSD.

Le test de cette première étape se lance avec `npm run test:merge`.

Les tests d'ajouts et de suppressions se lancent avec `npm run test:merge-structure`.

Les tests de déplacements se lancent avec `npm run test:merge-moves` et `npm run test:merge-permutations`.

Le test de fusion du contenu mixte se lance avec `npm run test:merge-mixed`.

Une instruction de traitement ne peut pas avoir `xml` pour cible, quelle que soit la casse. Les espaces qui séparent sa cible de ses données sont normalisés. Les espaces internes et finaux des données restent significatifs.

Les différences dans le prologue ou l'épilogue peuvent être fusionnées séparément. Si les commentaires sont ignorés, ceux du document de départ sont conservés. Une variation du nombre d'instructions pouvant déplacer ces commentaires est refusée. Les tests se lancent avec `npm run test:outside-root` et `npm run test:merge-outside`.

Le comparateur détecte aussi certains changements de parent lorsque les deux parents sont déjà associés et que l'identifiant complet est unique dans chaque document. Une modification de l'élément déplacé reste visible. Une identité globale dupliquée est signalée comme ambiguë. Si deux clés automatiques uniques, par exemple `id` et `code`, désignent des éléments différents, le groupe est classé « À vérifier » dans les deux sens. Choisir une clé manuelle permet de préciser l’association avant de fusionner. Leur fusion peut être prévisualisée si les parents et repères sont fiables. Un échange partiel sans repère est refusé. Les tests se lancent avec `npm run test:cross-parent` et la mesure sur 10 Mo avec `npm run benchmark:cross-parent`.

Le test de fusion entre parents se lance avec `npm run test:merge-cross-parent`.

Après compilation et démarrage de la prévisualisation, `npm run benchmark:merge-whitespace` mesure trois fusions par variante pour deux XML de 10 Mo contenant 30 000 éléments. Il permute les deux premiers éléments et vérifie que la copie correspond exactement à la cible, avec et sans saut de ligne entre les éléments.

Les mesures locales de fusion, de validation XSD, de navigation et d'annulation sur 10 Mo sont documentées dans [benchmarks/RESULTATS.md](benchmarks/RESULTATS.md). Elles se rejouent avec `npm run benchmark:merge`, `npm run benchmark:xsd` et `npm run benchmark:navigation` lorsque le site compilé est servi localement.


## Vérification du chemin GitHub Pages

Après `npm run build`, lancer `npm run test:pages`. Le test sert les fichiers compilés à la racine, vérifie une comparaison avant et après actualisation, puis une validation XSD. Il contrôle le chargement des workers et des modules WebAssembly ainsi que les erreurs de requête. Il utilise un navigateur Playwright installé localement et ne nécessite pas de serveur de prévisualisation séparé. Le workflow GitHub Actions lance ce contrôle avant de préparer l’artefact destiné à Pages. La publication réelle reste une étape distincte.

Le benchmark mémoire se lance avec `npm run benchmark:memory` lorsque le site compilé est servi localement. Il démarre Chromium avec un profil temporaire, mesure cinq comparaisons, l’arborescence, les exports JSON/XML/HTML et le remplacement des sources. Il échantillonne les processus du navigateur et, sur macOS, leur empreinte avec `footprint`. Ces mesures approximatives incluent le navigateur et ne représentent pas uniquement la mémoire du comparateur.


## Accessibilité

Après compilation, `npm run test:accessibility` vérifie les règles WCAG 2 A et AA et WCAG 2.1 A et AA couvertes par axe sur plusieurs écrans. Le test vérifie aussi l’accès au choix de fichier au clavier, le repère de focus, la lecture des lignes et l’état des filtres. Définir `BROWSER=firefox` ou `BROWSER=webkit` pour les moteurs Playwright correspondants. Sur macOS, avec le réglage clavier par défaut de WebKit, Option-Tab permet d’atteindre tous les contrôles. Ces contrôles automatiques ne remplacent pas une revue manuelle, notamment avec un lecteur d’écran.

Les scénarios de charge de 10 Mo se rejouent avec `npm run benchmark:scenarios` lorsque le site compilé est servi localement. Le script vérifie les documents identiques, un ajout avec déplacement et modification, les identifiants ambigus, un XML sur une ligne, une erreur en fin de fichier et une annulation suivie d’une nouvelle comparaison.

La suite navigateur complète comprend tous les scripts `test:*` de `package.json`. Sur la version compilée, démarrer `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`, puis lancer les scripts depuis un autre terminal. Les tests de lignes couvrent aussi les fins CR seules.

Lorsqu’un traitement est annulé, l’interface le signale et ne présente aucun résultat. `npm run test:cancellation` vérifie l’annulation, l’absence de résultat tardif et la relance.

La comparaison affiche ses étapes principales sans estimer de pourcentage. Le traitement peut être annulé à chaque étape. Le test se lance avec `npm run test:progress` après compilation.

Le résultat distingue les éléments identifiés, les opérations confirmées et les cas à vérifier. Plusieurs opérations sur un même élément sont comptées séparément. Les changements situés hors de la racine comptent comme opérations sans être comptés comme éléments. Les cas ambigus sont comptés par groupe à vérifier, sans présumer du nombre d’éléments concernés. Ces compteurs figurent aussi dans les exports JSON, XML et HTML. Le test se lance avec `npm run test:result-summary`.

Les associations incertaines présentent les candidats de chaque version, paginés par 25 avec accès direct à une page. Chaque candidat indique sa ligne, sa position parmi ses frères et un aperçu abrégé. Un clic affiche sa balise dans la source. Pour un identifiant non unique entre parents, la liste inclut tous les éléments partageant cet identifiant, même ceux déjà associés. La liste ne choisit pas elle-même une association. Les candidats sont inclus dans les exports, sous forme de tableaux JSON pour les champs correspondants du rapport XML. Le test se lance avec `npm run test:candidates`.

`npm run benchmark:candidates` mesure un grand groupe de candidats sur 10 Mo. `CROSS_PARENT=1 npm run benchmark:candidates` utilise le scénario entre parents.
