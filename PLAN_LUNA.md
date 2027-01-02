# xmlComparator · Guide d’exécution pour Luna

**But** — livrer une application web fiable sur GitHub Pages pour deux XML de 10 000 000 octets chacun. Commencer par éliminer les fausses égalités. Garder les fichiers sur l’appareil et les originaux intacts.

[Plan fonctionnel](PLAN.md) · [Installation](README.md) · [Mesures](benchmarks/RESULTATS.md) · [Tests disponibles](package.json) · [Publication](.github/workflows/pages.yml)

## Consigne à donner à Luna

> Ouvre le dépôt xmlComparator. Lis PLAN_LUNA.md et la section correspondante de PLAN.md. Exécute les étapes 00 à 22 dans l’ordre, une à la fois. Commence à la première case ouverte et vérifie l’état réel du code avant de la reprendre. Implémente les corrections, exécute les tests et inscris les preuves dans le journal. Continue sans attendre mon accord entre les étapes. En cas de blocage réel, poursuis les tâches indépendantes. Termine par un bilan des tests, des limites et de la prochaine action. Cette mission s’arrête à la version locale prête à publier. Ne publie rien et ne commence pas les évolutions D sans consigne correspondante.

**Reprise après interruption** — relire le journal en fin de fichier et `git status --short`. Conserver les changements déjà présents, y compris les plans locaux. La révision auditée était `607c7cf`. Si le dépôt a évolué, vérifier chaque anomalie sur la version courante. Ne jamais revenir à une ancienne révision pour suivre ce guide.

## Mode de travail

1. Lire uniquement la fiche en cours, ses tests et les fichiers concernés. Affecter à la fiche un résultat observable.
2. Pour une anomalie, écrire un test de régression. L’exécuter avant la correction et vérifier qu’il échoue pour la raison attendue. Si le cas passe déjà, vérifier la couverture et garder la preuve. Tester les deux sens quand on inverse les XML.
3. Corriger le strict nécessaire. Garder les formats d’export et profils existants compatibles. Ne jamais affaiblir une assertion pour faire passer un test. Les fiches 01 et 06 servent uniquement à reproduire les anomalies. Leurs tests peuvent rester en échec jusqu’aux corrections indiquées.
4. Exécuter les contrôles de la fiche sur le code actuel, puis `git diff --check`. Examiner le diff et les fichiers non suivis. Si un test échoue, diagnostiquer et corriger avant tout travail dépendant.
5. Pour valider une fiche, ajouter une ligne de preuve au journal puis cocher sa case. Une vérification manuelle non réalisée reste ouverte. Noter le blocage, son impact et la reprise exacte. Maintenir les cases de [PLAN.md](PLAN.md) en accord avec les groupes réellement terminés. Les contrôles manuels et la seconde machine peuvent rester en attente pendant les travaux indépendants.

Utiliser des XML synthétiques. Ne jamais charger une ressource externe indiquée dans un document. Préserver les limites d’expansion des entités. Une incertitude, une erreur ou une analyse incomplète doit rester visible. Aucun travail sur le bureau ou la bibliothèque Java.

## Commandes de référence

Lancer les commandes à la racine du dépôt. Arrêter la séquence à la première erreur. Les noms `test:…` et `benchmark:…` ci-dessous désignent `npm run` suivi du nom complet.

**R — tests Rust** après toute modification du moteur.

```sh
cargo test --manifest-path wasm/Cargo.toml --locked
```

**W — reconstruire le moteur** lors de la première installation et après tout changement Rust. Générer `wasm/pkg` avant le contrôle TypeScript.

```sh
cargo build --manifest-path wasm/Cargo.toml --release --target wasm32-unknown-unknown --locked
wasm-bindgen wasm/target/wasm32-unknown-unknown/release/xml_comparator.wasm --target web --out-dir wasm/pkg
```

**V — vérifier la version web** après W ou tout changement du code de l’application. Refaire V avant les tests navigateur si les sources ont changé.

```sh
npm run typecheck
npm run build
```

**S — servir la version compilée** dans un terminal séparé. Depuis un autre terminal, exécuter les tests et les mesures. Relancer le serveur après reconstruction si nécessaire. Plusieurs tests contrôlent explicitement le port 4173. Si le port est occupé, identifier le service et ne pas interrompre un autre projet.

```sh
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

**T — tous les tests navigateur** avec S actif. Ce bloc appelle chaque script individuel `test:*` de `package.json`, y compris les nouveaux. Garder les commandes qui lancent toute la suite en dehors de ce préfixe pour éviter une récursion. `test:pages` démarre son propre serveur.

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
const tests = Object.keys(scripts).filter(name => name.startsWith('test:'))
if (!tests.length) throw Error('Aucun script de test')
for (const name of tests) {
  const result = spawnSync('npm', ['run', name], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
console.log(tests.length, 'scripts réussis')
JS
```

## P0 · Rendre le résultat fiable

### Préparation

- [x] **00 · Établir le point de départ.** Vérifier `git rev-parse --show-toplevel`, `git status -sb` et `git rev-parse --short HEAD`. Lire les consignes du dépôt. Vérifier Node.js (22 en CI), Rust, la cible `wasm32-unknown-unknown` et `wasm-bindgen --version` (0.2.131 pour la révision auditée). Si nécessaire, installer les dépendances avec `npm ci` et les navigateurs avec `npx playwright install chromium firefox webkit`. Lancer R, W, V, S, T puis `npm run benchmark:browser`. Noter séparément les échecs préexistants. Référence historique sur Chromium au moment de l’audit — 47 tests Rust réussis, une mesure ignorée et 24 scripts navigateur réussis. Ne pas imposer ces nombres aux versions suivantes.

### Contenu XML · A1 à A4

- [x] **01 · Reproduire les trois fausses égalités.** Dans le module `tests` de [lib.rs](wasm/src/lib.rs), ajouter trois tests séparés dont les noms commencent par `regression_content_`. Utiliser `compare(a,b,"",true)` pour le mode automatique et `compare_with_options` pour les exclusions. Exécuter `cargo test --manifest-path wasm/Cargo.toml --locked regression_content_`. Consigner, pour chaque cas, le résultat observé. Cette fiche valide la reproduction. Les trois corrections sont vérifiées aux étapes suivantes.

| Cas | Départ | Arrivée | Résultat requis |
|---|---|---|---|
| A1 | `<r><!--note--><a/></r>` | `<r><a/><!--note--></r>` | Un changement du contenu de `r`. Zéro si les commentaires sont ignorés. |
| A2 | `<r><?job ok?><a/></r>` | `<r><a/><?job ok?></r>` | Un changement du contenu de `r`, même si les commentaires sont ignorés. |
| A3 | `<r><a/>&#160;<b/></r>` | `<r><a/><b/></r>` | Un changement de texte, y compris avec l’indentation ignorée. |

- [x] **02 · A1 et A2, ordre relatif.** Examiner `relevant_content`, `fingerprint`, `equivalent` et `compare_nodes`. Conserver la position des commentaires et instructions par rapport aux enfants associés. Tester une insertion avant un commentaire sans déplacement relatif des enfants existants. Un seul ajout doit apparaître. Lancer R, W, V et `test:outside-root`. Seul le test A3 encore en attente peut échouer parmi les nouveaux tests de 01.
- [x] **03 · A3, espaces.** Pour l’indentation XML, considérer uniquement espace ordinaire, tabulation, LF et CR. Tester U+00A0 littéral et encodé, un texte composé d’une seule espace, le contenu mixte et `xml:space="preserve"` hérité puis `default`. Harmoniser [le moteur](wasm/src/lib.rs), [le formatage](src/toolsWorker.ts) et [la fusion](src/mergeWorker.ts). Vérifier que le formatage conserve U+00A0 et que la fusion refuse de le perdre. Exécuter R, W, V, `test:xml-tools` et `test:merge-mixed`. Les trois tests de 01 doivent réussir.
- [x] **04 · A3, positions.** Avec des fichiers UTF-8 chargés depuis le disque, tester des lignes séparées par LF, CRLF puis CR seul, avec `é` et un emoji avant l’écart. Dans [worker.ts](src/worker.ts) et le moteur, garder des numéros de ligne concordants, une seule coupure pour CRLF et les offsets en octets d’origine. Vérifier la balise surlignée dans les deux panneaux et l’export JSON. Rejouer `test:long-lines` et `benchmark:browser`.
- [x] **05 · A4, racine renommée.** Comparer `<a x="1"><v>1</v></a>` et `<b x="2"><v>2</v></b>`. Signaler le nom, l’attribut et le texte du fils lorsqu’ils sont comparables. Si le détail est indéterminé, marquer la comparaison incomplète avec le motif exact. Ne pas attribuer ce cas à une DTD. Tester deux racines sans enfants et des espaces de noms différents. Vérifier le moteur, [report.ts](src/report.ts), [main.tsx](src/main.tsx) et `test:result-summary`. Interdire toute fusion fondée sur une association incertaine.

### Fusion, chemins et résultats · B1 à B5

- [x] **06 · B1, reproduire la copie inattendue.** Dans `test:merge-structure`, ignorer `prive` et passer de `<r><a/></r>` à `<r><a/><b prive="synthetique"/></r>`. Sélectionner l’ajout. Constater si l’attribut est repris sans avertissement. Tester aussi la suppression inverse, une branche exclue par XPath et un commentaire ignoré. Ajouter un témoin où l’exclusion ne touche aucune branche sélectionnée. Cette fiche valide les reproductions avant 07.
- [x] **07 · B1, protéger la copie.** Transmettre les exclusions actives de [main.tsx](src/main.tsx) à [MergePanel.tsx](src/MergePanel.tsx) et [mergeWorker.ts](src/mergeWorker.ts). Avant toute copie ou suppression, expliquer quelles données ignorées sont concernées et bloquer l’opération si leur conservation est incertaine. Ne jamais supprimer silencieusement l’attribut pour contourner le problème. Laisser passer le témoin. Vérifier les originaux, la copie et l’absence de téléchargement après refus. Lancer `test:merge`, `test:merge-structure`, `test:merge-outside` et `test:merge-mixed`.
- [x] **08 · B2, rang dans la source.** Dans `<r><a/><b v="1"/></r>` changer `v`. Le chemin doit être `/r/b[1]/@v`. Calculer l’indice parmi les frères de même nom développé dans la source originale, avant exclusions. Garder séparés le rang de déplacement, la position interne de fusion et l’indice XPath. Tester deux `b` dont le premier est exclu. Le second reste `b[2]`. Lancer R et `test:xpath-exclusions` après reconstruction.
- [x] **09 · B2, chemins avant et après.** Vérifier par évaluation XPath que les chemins de chaque côté retrouvent le nœud concerné après changement de parent, déplacement et changement de préfixe. Tester une clé avec les deux types de guillemets. Préserver les chemins lisibles et les positions de fusion. Vérifier les trois exports, `test:cross-parent`, `test:merge-cross-parent` et `test:composite-keys`.
- [x] **10 · B3, filtre.** Dans `test:browser`, filtrer sur « Ajout » puis comparer deux documents qui ne diffèrent que par un attribut. Réinitialiser le filtre lors du lancement d’une nouvelle paire dans [main.tsx](src/main.tsx). Le premier détail apparaît, le compteur indique 1 / 1 et les trois vues conservent la sélection. Permettre de retirer le filtre en un clic. Rejouer aussi depuis `test:directories`.
- [x] **11 · B4, XPath et DTD.** Avec `<!DOCTYPE r SYSTEM "local.dtd"><r><x/></r>` et `//x`, tester recherche, aperçu, exclusion et dossiers. Harmoniser [toolsWorker.ts](src/toolsWorker.ts) et [compareWithRules.ts](src/compareWithRules.ts). Refuser la sélection sur une DTD non évaluée avant de fournir un décompte. Sans XPath, conserver la comparaison incomplète et son motif. Aucune tentative de lecture externe. Tester aussi le DOCTYPE simple et les entités textuelles autorisées. Lancer `test:doctype`, `test:xml-tools` et `test:xpath-exclusions`.
- [x] **12 · B5, dossiers.** Reproduire d’abord le classement de deux XML identiques avec DTD externe. Utiliser `summarizeChanges` dans [directoryWorker.ts](src/directoryWorker.ts) et adapter [Directories.tsx](src/Directories.tsx). Afficher « Incomplet », le motif et zéro opération confirmée. Pour un doublon ambigu, afficher « À vérifier ». Si une autre modification est confirmée, la compter séparément. Vérifier `test:directories` et `test:result-summary`.
- [x] **13 · Passage P0.** Automatiser pour A1 à A4 la concordance du titre, du détail, des compteurs, des trois exports et du dossier. Vérifier les tests B1 à B5. L’exemple intégré doit donner un produit concerné, un déplacement de A de 1 à 3 et un prix de 10 à 12. Fusionner les deux opérations dans une copie, puis la comparer à la cible. Attendre zéro écart et deux originaux inchangés. Relancer R, W, V et T. Ne valider P0 que si tout passe.

## P1 · Préparer la version stable

- [ ] **14 · C1, automatisation.** Dans [pages.yml](.github/workflows/pages.yml), conserver l’ordre R, W, V. Automatiser S et T sur Chromium. Attendre une réponse HTTP de la version compilée avant les tests. Fermer uniquement le serveur démarré par la suite, même en cas d’erreur. Afficher le nom de chaque test et transmettre son code d’échec. Vérifier localement, avec un échec simulé dans une copie temporaire, que l’exécution s’arrête. Supprimer la simulation. La publication doit toujours dépendre du succès des tests. La preuve du fonctionnement sur GitHub sera relevée en 23.
- [x] **15 · C5, corriger la mesure.** Adapter [browser-benchmark.mjs](benchmarks/browser-benchmark.mjs) et [navigation-cancel.mjs](benchmarks/navigation-cancel.mjs). Attendre les compteurs définitifs et le bon identifiant surligné des deux côtés pour la comparaison en cours. Ne pas réutiliser les extraits de l’essai précédent. Le premier script vérifie 1 235 prix, le second utilise un autre catalogue de 1 200 écarts. Conserver ces deux contrôles distincts.
- [x] **16 · C5, valider la charge.** Sur deux fichiers de 10 000 000 octets chacun, séparer le premier démarrage puis faire cinq passages. Exécuter `benchmark:browser`, `benchmark:navigation`, `benchmark:scenarios` et `benchmark:doctype`. Vérifier les délais ci-dessous, y compris le dernier écart sur une ligne unique. Étendre `test:cancellation` et `test:progress` pour cibler les trois phases. Si une phase est trop brève pour être observée, la tester avec synchronisation contrôlée et signaler séparément les temps réels.
- [ ] **17 · C6, mémoire et cas coûteux.** Rejouer `benchmark:memory` dans Chromium. Mesurer cinq comparaisons successives, l’arbre, les trois exports et le remplacement des sources. Distinguer le navigateur entier des données de l’application. Rejouer `benchmark:candidates`, `benchmark:xpath`, `benchmark:cross-parent`, `benchmark:merge` et `benchmark:xsd`. Ajouter un scénario à clé composée. Vérifier les résultats attendus avant d’interpréter les temps.
- [x] **18 · C7, optimisation ciblée.** Si un seuil est dépassé ou si l’interface se bloque, mesurer séparément l’analyse XPath, le calcul, les échanges avec le worker, l’arbre et les exports. Traiter un seul coût démontré à la fois. Rejouer le même jeu de données et comparer les rapports avant et après. Sans problème mesuré, consigner le résultat et conserver le code.
- [ ] **19 · C2 et C5, autres environnements.** Rejouer les parcours principaux et la charge sur Chromium, Firefox et WebKit. Pour changer de moteur, utiliser par exemple `BROWSER=firefox npm run test:browser` puis `BROWSER=webkit npm run test:browser`. Couvrir aussi les dossiers, les exclusions, la fusion, le XSD, le DOCTYPE et les exports. Répéter les mesures sur une seconde machine moins puissante. Noter ce qui reste à mesurer et définir un budget mémoire à partir des résultats disponibles sur les deux machines.
- [ ] **20 · C2 et C3, contrôles manuels.** Lancer `test:accessibility`. Dans Safari réel, déposer les fichiers, ouvrir une paire depuis un dossier, naviguer au clavier, télécharger les trois exports et valider un XSD local. Avec VoiceOver, contrôler les annonces de progression, d’erreur, d’annulation, des candidats et d’un refus de fusion. Vérifier le zoom à 200 % et une fenêtre étroite. Garder les contrôles non réalisés en attente. Un test WebKit ou axe ne suffit pas à les cocher.
- [x] **21 · C4, confidentialité.** Intercepter les requêtes des scénarios XML, DTD, XPath, XSD, annulation et export. Utiliser une valeur synthétique reconnaissable. Vérifier qu’aucune partie des documents ne figure dans les URL, en-têtes ou corps envoyés, qu’aucune référence externe n’est sollicitée et que les profils ne stockent que les réglages. Lancer `test:pages` pour le sous-chemin et l’actualisation.
- [x] **22 · Bilan local.** Refaire R, W, V, S si nécessaire, puis T. Examiner `git status --short` et `git diff --check`. Actualiser [README.md](README.md), [RESULTATS.md](benchmarks/RESULTATS.md) et les deux plans. Présenter les corrections, les tests réellement lancés, les mesures et les vérifications en attente. Si une condition de stabilité manque, préciser laquelle. Ne pas annoncer de mise en ligne à cette étape. Fermer le serveur local lancé pour la mission.

### Seuils de décision

| Objet | Réussite attendue |
|---|---|
| Catalogue | 1 235 modifications exactes dans le JSON. Médiane ≤ 2 s jusqu’aux deux extraits navigables. |
| Navigation | Sur 100 sélections, le 95ᵉ centile du délai des deux bons extraits est ≤ 100 ms. |
| Annulation | Retour des commandes en moins de 1 s en lecture, calcul et préparation des extraits. Aucun résultat périmé après relance. |
| Mémoire | Consigner le pic, la valeur après remplacement, l’outil et le périmètre. Aucun seuil arbitraire déduit d’un relevé isolé. |

Noter la révision, le matériel, le navigateur, le profil, le nombre de nœuds, le premier essai, la médiane et l’étendue. Les 815 ms historiques mesuraient seulement l’arrivée du titre. Ils ne servent pas à conclure à une régression avec le nouveau protocole.

### Publication distincte · C4

- [ ] **23 · Publier et vérifier lorsque la publication fait partie de la mission.** Contrôler le dépôt `xmlComparator/xmlComparator`, la branche et les fichiers destinés à la publication. Ne pas embarquer de documents privés, de résultats bruts ou de fichiers sans rapport. Après publication sur `main`, vérifier le succès des tâches de construction et déploiement pour la bonne révision. Sur [le site](https://xmlcomparator.github.io/xmlComparator/), recharger la page, rejouer l’exemple, un export et `BASE_URL=https://xmlcomparator.github.io/xmlComparator/ npm run test:doctype`. Noter l’URL de l’exécution GitHub Actions et le résultat. Un test local seul ne valide pas 23.

## P2 · Évolutions à lancer après stabilisation

Exécuter les fiches D dans l’ordre pour une mission couvrant la suite du plan. Si une seule fiche est demandée, traiter ses prérequis puis cette fiche. Pour chaque changement d’option, tester le réglage désactivé, le profil sauvegardé puis rechargé, un ancien profil, les dossiers et les trois exports. Lancer R si le moteur change, W si nécessaire, V puis T à la fin de chaque lot.

- [ ] **D1a · DOCTYPE, disponibilité.** Indiquer les opérations possibles avant leur sélection. Distinguer déclaration simple, entités internes textuelles et DTD non évaluée. Tester les deux côtés avec `test:doctype`.
- [ ] **D1b · DOCTYPE, formatage.** Commencer par `<!DOCTYPE r><r><a/></r>`. Préserver la déclaration et son ordre dans le prologue. Vérifier par relecture et `test:xml-tools`. Adapter uniquement les tests de refus devenus obsolètes et conserver un cas refusé.
- [ ] **D1c · DOCTYPE, fusion.** Avec deux déclarations simples identiques, changer un attribut puis fusionner. Vérifier la copie, le prologue et les originaux. Refuser les déclarations incompatibles tant que leur traitement n’est pas défini. Lancer `test:merge` et `test:merge-outside`.
- [ ] **D1d · DOCTYPE, XSD.** Tester un document valide et un invalide avec déclaration simple. Vérifier le schéma principal et ses dépendances locales. Aucun chargement de DTD externe. Lancer `test:xsd` et `test:doctype`.
- [ ] **D1e · Entités internes.** Reprendre D1b, D1c et D1d séparément pour les entités textuelles bornées. Préserver déclaration, références et valeurs. Garder le refus explicite dès que leur fidélité ne peut pas être garantie. Rejouer `benchmark:doctype`.
- [ ] **D2a · Espaces par chemin.** Ajouter une règle limitée aux chemins choisis. Vérifier texte mixte, retours de ligne, U+00A0 et `xml:space`. Rejouer A3.
- [ ] **D2b · Décimaux exacts.** Sur le chemin du prix seulement, rendre `10.00` et `10` équivalents. Garder `001` et `1` distincts pour les identifiants. Tester de grandes valeurs et des décimales longues sans conversion en flottant.
- [ ] **D3 · Noms XML.** Ajouter et tester séparément la sensibilité aux préfixes, l’ignorance des URI avec avertissement de collision et l’ordre des attributs. Prévisualiser les exclusions par nom et prévenir avant d’exclure une clé automatique. Rejouer `test:exclusions` et `test:xpath-exclusions`.
- [ ] **D4 · Clés et associations.** Introduire la portée par chemin, puis montrer unicité et recouvrement des clés candidates. Lorsque `id` change et `code` reste stable, permettre une relance sur `code`. Pour des interprétations concurrentes, expliquer l’incertitude. Rejouer `test:candidates` et `test:composite-keys`.
- [ ] **D5 · Fusion complexe.** Tester un déplacement imbriqué, un repère déplacé, puis une sélection partielle conflictuelle. Préserver les valeurs non retenues, refuser une insertion ambiguë et comparer la copie complète à la cible. Rejouer `test:merge-moves`, `test:merge-permutations` et `test:merge-cross-parent`.
- [ ] **D6 · Navigation.** Paginer la recherche XPath, atteindre le 101ᵉ résultat, ouvrir sa branche et retrouver la même sélection dans les trois vues. Charger les branches inchangées à la demande. Mesurer avec `benchmark:navigation`.
- [x] **D7 · Aide.** Expliquer depuis le résultat les clés, règles, limites UTF-8 et XSD 1.0, les raccourcis et les données incluses dans les exports. Le [guide bilingue](https://xmlcomparator.github.io/#guide) et le README couvrent les neuf rubriques. Contrôles au clavier et sur mobile avec `test:language` et `test:accessibility` sur Chromium, Firefox et WebKit.

Rester au stade de l’étude pour les DTD avancées, les autres encodages, XSD 1.1 et le rapport global de dossiers. Voir la section 6 de [PLAN.md](PLAN.md).

## Journal de reprise

Une ligne par étape et par tentative bloquée. Remplacer la ligne initiale au démarrage. Ne jamais coller de données utilisateur.

| Étape | État | Fichiers et commandes | Résultat observé ou blocage | Prochaine action |
|---|---|---|---|---|
| 00 | Validée | Révision source `607c7cf`; R, W, V; 24 scripts navigateur; benchmark `browser` | 47/0/1 baseline Rust; 24 scripts réussis. Benchmark final de référence, Chromium 161, M3 Max, 123 455 éléments par fichier, 1 235 différences vérifiées : 834, 812, 815, 816, 818 ms, médiane 816 ms. | Terminer les corrections P0 |
| 01 | Validée | `wasm/src/lib.rs`; `cargo test ... regression_content_` | Les trois cas ont échoué sur la base de départ : déplacement commentaire, déplacement instruction, U+00A0 | Garder les tests comme régressions |
| 02 | Validée | `wasm/src/lib.rs`; R complet | Ordre des marqueurs enfant/commentaire/instruction conservé dans les nœuds avec commentaires ou instructions. Insertions structurelles existantes toujours testées. | Étape suivante |
| 03 | Validée | `wasm/src/lib.rs`, `src/toolsWorker.ts`, `src/mergeWorker.ts`; R, W, V, `test:xml-tools`, `test:merge-mixed`, `test:long-lines` | Espaces XML, U+00A0, texte mixte, `xml:space`, CR/LF/CRLF, accents et emoji vérifiés. La deuxième revue ajoute la position des espaces, les tabulations des attributs et la relecture des retours chariot après fusion et formatage. La quatrième vérifie les permutations avec indentation significative et les contenus vides. | Étape suivante |
| 04 | Validée | `src/worker.ts`, `wasm/src/lib.rs`, `src/readXml.ts`, `tests/long-lines.mjs`; `test:long-lines`, `test:candidates` | Ligne 3 et surlignage corrects; offsets UTF-8 fichier avec/sans BOM des deux côtés et offsets candidats vérifiés. Texte collé sans offset brut. | Étape suivante |
| 05 | Validée | `wasm/src/lib.rs`; test `regression_content_changed_root_keeps_inner_changes` | Le nom de la racine, son attribut et le texte du fils donnent trois opérations; test Rust réussi | Étape suivante |
| 06 | Validée | `tests/merge-structure.mjs` | Reproduction synthétique avec un attribut `secret` inclus dans une branche ajoutée; témoin sans attribut ignoré vérifié | Appliquer la protection |
| 07 | Validée | `src/MergePanel.tsx`, `src/main.tsx`, `src/mergeWorker.ts`, `tests/merge-structure.mjs`; `test:merge-structure` | Fusion refuse l’ajout ou la suppression qui ferait perdre des éléments exclus; la branche non concernée reste fusionnable. En deuxième revue, les exclusions positionnelles sont préservées, les ajouts et changements de parent suivent le même ordre cible. La troisième revue vérifie les exclusions présentes d’un seul côté, les répétitions et le refus des repères incompatibles. La quatrième vérifie `xsi:type` par relecture de la copie et validation XSD. La cinquième couvre le préfixe manquant, les ajouts en mode strict, les suppressions du dernier enfant et les clés contradictoires. | Étape suivante |
| 08 | Validée | `wasm/src/lib.rs`; `tests/paths.mjs`; R et `test:paths` | `/r/b[2]/@v` après exclusion et rang d’origine conservé; chemins évalués dans les deux versions, EQName namespace et clé avec les deux types de guillemets testés. | Étape suivante |
| 09 | Validée | `test:paths`, `test:review`, `test:cross-parent`, `test:merge-cross-parent`, `test:composite-keys` | Les chemins sont évalués dans les originaux. Une clé en double masquée par exclusion donne le rang d’origine et sélectionne un seul attribut. Chemins contrôlés dans les trois rapports. Les chemins des instructions de traitement sont réévalués sur les nœuds attendus dans `test:review`. Recherche et exclusion vérifiées après `xmlns=""` et pour des clés avec CR ou LF. | Étape suivante |
| 10 | Validée | `src/main.tsx`, `tests/browser-check.mjs`; Chromium, Firefox, WebKit | Test filtre Ajout puis nouvelle comparaison Modification. Détail visible et compteur `1 / 1` | Étape suivante |
| 11 | Validée | `src/compareWithRules.ts`, `tests/doctype.mjs`; Chromium, Firefox, WebKit | Recherche et aperçu/exclusion XPath refusent une DTD externe non évaluée; test DTD sans requête réseau réussi. Les fins de ligne de la DTD et la position des instructions par rapport au DOCTYPE sont vérifiées. | Étape suivante |
| 12 | Validée | `src/directoryWorker.ts`, `src/Directories.tsx`, `tests/directories.mjs`; Chromium, Firefox, WebKit | Paire à DTD externe identique classée Incomplet, motif visible; les statuts dossiers existants passent | Étape suivante |
| 13 | Validée | `test:review` et `test:e2e-stability` sur les trois moteurs | Sept paires dont A1 à A4 concordent entre dossier, détail et trois exports. L’exemple donne A déplacé de 1 à 3 et son prix de 10 à 12. Copie comparée à la cible sans écart, originaux inchangés. | Étape suivante |
| 14 | Partiellement validée | `.github/workflows/pages.yml`; suite complète exécutée localement | Le workflow lance tous les scripts `test:*` derrière le serveur compilé. Syntaxe relue; une exécution réelle sur GitHub Actions n’a pas été faite car aucune publication n’est demandée. | Conserver en attente de CI distante |
| 15 | Validée | `benchmarks/browser-benchmark.mjs`, `benchmarks/navigation-cancel.mjs`; benchmarks Chromium | Les mesures attendent le bon identifiant dans les deux extraits; résultats finaux consignés dans `benchmarks/RESULTATS.md` | Étape suivante |
| 16 | Validée localement | `benchmark:browser`, `benchmark:merge-whitespace`, `benchmark:unkeyed`, `benchmark:navigation` et `test:cancellation-phases` | Après la sixième revue, fusion avec sauts de ligne en 740 ms sur 30 000 éléments. Premier passage catalogue 1 355 ms, médiane des cinq suivants 1 330 ms. Avec DOCTYPE, médiane de 649 ms jusqu’au résumé. Lors de la précédente campagne, 80 000 enfants sans clé en 846,7 ms. Navigation P95 67,5 ms. Annulation réelle en 31,6 ms et relance vérifiée dans les trois phases contrôlées. Autres scénarios mesurés lors de la campagne précédente. | Voir RESULTATS.md |
| 17 | Partiellement validée | `benchmark:memory`, `benchmark:xpath`, `benchmark:cross-parent`, `benchmark:merge`, `benchmark:xsd`, `benchmark:candidates`, `benchmark:doctype`, `benchmark:composite-keys` | Rejoués sur M3 Max. Mémoire inclut cinq comparaisons, arbre, trois exports et remplacement: pic RSS 2 100.2 Mio, `footprint` 1 408.5 Mio, processus navigateur entier. Clé composée: 40k éléments, 10 Mo, médiane 842 ms. Seconde machine absente; budget mémoire en attente. | Seconde machine pour établir un budget |
| 18 | Validée | Corrections ciblées et benchmarks de référence | Les coûts mesurés sont sous les seuils locaux. Aucune optimisation globale spéculative ajoutée | Étape suivante |
| 19 | Partiellement validée | 31 scripts `test:*` sur Chromium, Firefox et WebKit; mesures de charge sur Chromium | Tous les tests navigateur passent sur les trois moteurs. Benchmarks spécialisés finaux sur Chromium; charge spécialisée Firefox/WebKit et seconde machine manquent. | Seconde machine et charge ciblée Firefox/WebKit |
| 20 | Partiellement validée | `test:accessibility` sur Chromium, Firefox, WebKit | Axe, clavier et zoom simulé automatisé passent. Safari réel, VoiceOver et vérification manuelle du zoom restent à faire; aucun résultat Safari n’est déduit de WebKit. | Safari réel et VoiceOver |
| 21 | Validée localement | Contrôle du marqueur synthétique décrit dans PLAN_CORRECTIONS.md et `test:pages` | Chromium, Firefox et WebKit ont émis respectivement 20, 20 et 25 requêtes locales. Aucune trace du marqueur dans les URL, en-têtes ou corps, les trois exports sans extraits ou le stockage web. Le profil contient les seuls réglages et son nom. Sous-chemin et actualisation vérifiés. | La vérification en ligne relève de 23 |
| 22 | Validée localement | README, `benchmarks/RESULTATS.md`, PLAN.md, PLAN_CORRECTIONS.md; R/W/V/T; `git diff --check` | Documentation et journaux réconciliés dans le dépôt. 77 tests Rust réussis, mesure native incluse. Les 31 scripts dont 81 cas dans `test:review` passent sur Chromium, Firefox et WebKit. Aucun déploiement. Safari réel, VoiceOver et seconde machine restent des contrôles manuels en attente. | Contrôles ouverts en 14, 17, 19 et 20 |
