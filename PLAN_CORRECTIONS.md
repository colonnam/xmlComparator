# xmlComparator · Plan de correction après audit

**Objectif** — obtenir une copie fusionnée fidèle, des chemins qui désignent les bonnes données et une comparaison fluide de deux fichiers de 10 Mo, y compris sans identifiants.

Ce document pilote les corrections de la version locale basée sur `607c7cf`. Il reprend les écarts constatés après le premier passage du [guide Luna](PLAN_LUNA.md). Le [plan général](PLAN.md) reste la référence pour les évolutions futures. Les cases ci-dessous suivent cette nouvelle campagne. Elles sont ouvertes au départ.

## Consigne à donner à l’agent

> Exécute PLAN_CORRECTIONS.md de 00 à 12. Commence à la première case ouverte. Pour chaque anomalie, reproduis le défaut, écris le test qui le révèle, applique la correction minimale, puis rejoue les contrôles indiqués. Inscris la preuve dans le journal avant de cocher la case. Continue de façon autonome. Si une vérification dépend d’un matériel indisponible, laisse-la ouverte et poursuis les travaux indépendants. Termine par le bilan local. Ne publie rien sur GitHub et ne commence aucune évolution D.

## Règles d’exécution

1. Conserver les modifications locales et les originaux XML. Utiliser uniquement des exemples synthétiques. Aucun téléchargement de DTD ou de schéma externe.
2. Pour chaque test de régression, vérifier que l’échec vient du résultat observé. Si la version courante est déjà correcte, fournir le test qui le démontre. Ne pas assouplir une assertion pour contourner un échec.
3. Les commandes R, W, V, S et T sont détaillées dans [Commandes de référence](PLAN_LUNA.md#commandes-de-référence). Après une modification Rust, lancer R (tests) puis W (WebAssembly). Après toute modification de l’application, lancer V (TypeScript et compilation) avant les tests navigateur. Servir cette compilation avec S sur `127.0.0.1:4173`. T exécute tous les scripts `test:*`. Chaque nom de script ci-dessous s’exécute avec `npm run`.
4. Si un contrôle échoue, corriger la cause et le rejouer avant une étape qui dépend du résultat. Exécuter `git diff --check` dans le dépôt, examiner les nouveaux fichiers et consigner les preuves. Une case cochée exige que tous les critères de sa fiche soient remplis.

## Phase 1 · Rétablir la fidélité de la comparaison et de la copie

### 00 · Figer la référence locale

- [x] **00** — Relever `git status -sb`, `git rev-parse --short HEAD` et `git diff --stat`. Inclure les fichiers non suivis utiles dans toute copie de travail. Vérifier les prérequis du [README](README.md), puis lancer R, W, V, S, T et `benchmark:browser`. Enregistrer versions, machine, profil et résultats. Le dernier audit donnait 52 tests Rust réussis, une mesure ignorée et 1 235 prix modifiés sur 123 455 produits. Ces chiffres servent de référence pour identifier une régression.

### 01 · Isoler l’erreur de comptage autour des commentaires

- [x] **01** — Dans [le moteur Rust](wasm/src/lib.rs), ajouter les cas ci-dessous dans les deux sens. Comparer les positions des commentaires et instructions relativement aux enfants associés. Les éléments ajoutés ou supprimés ne doivent pas, à eux seuls, déclencher un second écart sur `/r/node()`. Vérifier la cohérence de `relevant_content`, `equivalent`, `fingerprint` et `compare_nodes`.

| Départ | Cible | Attendu dans le sens indiqué |
|---|---|---|
| `<r><a/><!--note--></r>` | `<r><a/><!--note--><b/></r>` | Un seul ajout de `b` |
| `<r><!--note--><a/></r>` | `<r><!--note--><a/><b/></r>` | Un seul ajout de `b` |
| `<r><!--note--><a/></r>` | `<r><a/><!--note--></r>` | Un changement, puis zéro si les commentaires sont ignorés |
| `<r><?job ok?><a/></r>` | `<r><a/><?job ok?></r>` | Un changement même si les commentaires sont ignorés |

**Validation** — R et `test:outside-root`. Pour les deux premières lignes, vérifier une seule suppression dans le sens inverse. Rejouer les insertions avec une instruction à la place du commentaire, puis avec deux commentaires consécutifs.

### 02 · Placer la balise au bon endroit dans la copie

- [x] **02** — Reprendre les cas 01 dans [le test de fusion structurelle](tests/merge-structure.mjs). Dans [mergeWorker.ts](src/mergeWorker.ts), revoir `place` pour tenir compte des commentaires et instructions qui séparent les éléments. Ne pas se fier uniquement au frère précédent. Si les repères sont incompatibles, expliquer le conflit et désactiver le téléchargement de cette copie.

**Validation** — pour la première ligne de 01, sélectionner uniquement l’ajout. Relire la copie avec un analyseur XML indépendant et vérifier l’ordre exact `a → commentaire note → b`. Vérifier aussi l’inverse, la fusion complète et une sélection partielle où un attribut non sélectionné garde sa valeur de départ. Le contrôle actuel `compare_xml(merged,merged,…)` vérifie la syntaxe. Ajouter une vérification indépendante des effets attendus. Rejouer `test:merge-structure`, `test:merge-moves`, `test:merge-mixed`, `test:merge-outside` et `test:merge-permutations`.

### 03 · Mesurer le ralentissement avant de modifier les chemins

- [x] **03** — Créer `benchmarks/unkeyed.mjs` et enregistrer le nouveau script `benchmark:unkeyed` dans [package.json](package.json). Le lancer **avant 04**. Produire deux fichiers de 10 000 000 octets chacun. Passer de `<r v="1">` à `<r v="2">` avec les mêmes enfants. Compléter par des espaces avant `</r>`. Tester 10 000, 20 000, 40 000 et 80 000 enfants `<x/>`, puis 40 000 enfants avec des `id` uniques.

**Validation** — par série, un démarrage séparé puis cinq passages mesurés du clic aux compteurs et au bon extrait dans les deux panneaux. Vérifier à chaque fois une seule modification sur `/r/@v`, de 1 à 2. Noter médiane, minimum, maximum et toutes les durées. Référence de l’audit à 40 000 enfants, 819 ms avec identifiants et 2 816 ms sans identifiant. Les 9 841 ms à 80 000 enfants provenaient d’un seul essai.

### 04 · Calculer les rangs avant les exclusions, en une passe

- [x] **04** — Ajouter le test ci-dessous avant la correction. Dans [lib.rs](wasm/src/lib.rs), numéroter les enfants de chaque parent par nom développé (URI et nom local), à partir de 1, pendant la lecture ou un parcours unique avant `apply_exclusions`. Conserver le rang d’origine sur chaque nœud. Remplacer les parcours répétés de `same_name_index` pour les nœuds associés, ajoutés et supprimés. Préserver `source_index` et le rang de déplacement, qui ont des usages distincts.

| Départ | Cible | Exclusion | Chemin attendu |
|---|---|---|---|
| `<r><b v="0"/><b v="1"/></r>` | `<r><b v="0"/><b v="2"/></r>` | `/r/b[1]` | `/r/b[2]/@v` |
| `<r><a/><b v="1"/></r>` | `<r><a/><b v="2"/></r>` | Aucune | `/r/b[1]/@v` |

**Validation** — R, `test:xpath-exclusions`, `test:merge-structure` et les séries de 03 sur le même matériel. Tous les chemins doivent viser les originaux. Consigner le gain à 40 000 et 80 000 enfants et vérifier que le moteur ne recompte plus les frères précédents à chaque chemin. Si les temps restent proches d’un quadruplement quand le nombre d’enfants double, localiser le coût restant avant de clore la fiche.

### 05 · Vérifier les deux chemins de chaque changement

- [x] **05** — Conserver le champ historique `path`. Fournir le chemin de destination lorsque la position, un ancêtre ou le nom de la racine change. Un ajout n’a qu’une destination et une suppression qu’une origine. Préserver la compatibilité des rapports et de la fusion. Pour les noms qualifiés, employer la représentation XPath 3.1 acceptée par le moteur de recherche, avec une conversion explicite si le chemin affiché est abrégé.

**Validation** — comparer `<a><v>1</v></a>` et `<b><v>2</v></b>`. L’écart de texte doit être rattaché à `a/v` au départ et `b/v` à l’arrivée. Pour chaque chemin de nœud ou d’attribut, évaluer la sélection dans l’original correspondant et contrôler la valeur obtenue. Couvrir un changement de parent, deux préfixes pour la même URI, des clés contenant les deux sortes de guillemets et le premier cas de 04. Vérifier le détail et les exports JSON, XML et HTML. Rejouer `test:cross-parent`, `test:merge-cross-parent` et `test:composite-keys`.

### 06 · Autoriser la fusion quand l’exclusion ne touche pas la branche

- [x] **06** — Dans [mergeWorker.ts](src/mergeWorker.ts), remplacer le refus de toute expression XPath non vide par un contrôle des nœuds réellement sélectionnés. Réutiliser [xpathTargets](src/xpathExclusions.ts) avec les positions dans chaque original. Examiner la branche d’arrivée pour un ajout et celle de départ pour une suppression. Vérifier les descendants et attributs. Bloquer uniquement les opérations risquant de copier ou supprimer des données ignorées, avec le chemin et le motif.

**Validation** — partir de `<r><a/></r>` et ajouter `<b/>` à la fin de `r`. La copie doit réussir avec `//inexistant` puis `//a`. Avec `<b secret="X"/>` et `//b/@secret`, refuser la copie et le téléchargement. Rejouer en sens inverse, avec un descendant exclu, une exclusion par nom et un commentaire ignoré. Vérifier que les deux originaux restent identiques. Lancer `test:merge`, `test:merge-structure` et `test:xpath-exclusions`.

## Phase 2 · Fiabiliser les rapports et la relecture

### 07 · Rendre explicite le contenu des exports

- [x] **07** — Comparer `<r secret="TEST_CONFIDENTIEL" v="1"/>` à la même racine avec `v="2"` en ignorant `secret`. Confirmer que le marqueur reste dans le contexte des trois formats actuels. Dans [main.tsx](src/main.tsx) et [report.ts](src/report.ts), avertir que les exclusions ne masquent pas les extraits. Proposer une option « Sans extraits source » qui retire les contextes et les aperçus des candidats des trois formats. Documenter que les chemins, valeurs comparées et règles peuvent encore contenir des données sensibles.

**Validation** — relire les fichiers téléchargés. Sans extraits, le marqueur du cas ci-dessus est absent, `/r/@v` et les valeurs 1 et 2 restent présents. Avec extraits, conserver le format existant. Les compteurs, ambiguïtés et statuts restent identiques. Rejouer `test:result-summary` et `test:candidates`.

### 08 · Unifier les statuts DTD et fiabiliser le test XPath

- [x] **08** — Avec `<!DOCTYPE r SYSTEM "local.dtd"><r v="1"/>`, comparer d’abord le fichier à lui-même puis modifier `v`. Harmoniser [directoryWorker.ts](src/directoryWorker.ts), le détail et les trois exports à partir de `summarizeChanges`. La paire est incomplète dans les deux cas. Afficher zéro puis une opération sous réserve et le motif « DTD non évaluée ». Aucune opération ne doit être qualifiée de confirmée sur cette paire.

**Validation** — dans [doctype.mjs](tests/doctype.mjs), cibler l’alerte de recherche dans `.xml-tools` et celle de l’aperçu dans `.notice.error`. Attendre la fin de chaque action et vérifier l’absence de décompte XPath. Tester aussi l’exclusion dans un dossier, la comparaison sans XPath, une déclaration simple et une ambiguïté sans DTD. Intercepter toute tentative de lecture externe. Lancer `test:doctype`, `test:directories`, `test:result-summary` et `test:xpath-exclusions`.

### 09 · Aligner les positions exportées avec les octets du fichier

- [x] **09** — Dans [readXml.ts](src/readXml.ts), relever séparément la longueur de la marque UTF-8 initiale de chaque fichier. Garder les positions internes relatives au texte décodé pour le surlignage. Pour préserver la compatibilité, conserver les champs existants et ajouter aux rapports les positions brutes dans le fichier, en octets à partir de zéro, y compris pour les candidats. Documenter les référentiels. Pour du texte collé, préciser qu’aucun fichier brut n’est disponible.

**Validation** — construire des fichiers dont le préfixe est `<r>`, un saut de ligne, `<pad>é😀</pad>`, puis un second saut avant `<x v="1"/>`. Fermer `r`. Modifier `v`. Vérifier la ligne 3, le bon surlignage des deux côtés et les décalages suivants dans les exports. Tester aussi un seul côté avec marque UTF-8.

| Fins de ligne | Sans marque | Avec marque de 3 octets |
|---|---:|---:|
| LF ou CR | 22 | 25 |
| CRLF | 24 | 27 |

Rejouer `test:long-lines` et `test:candidates`. Compléter `test:xml-tools` et `test:merge-mixed` avec une espace insécable littérale puis `&#160;`. Vérifier la conservation du caractère après relecture de la copie et le respect de `xml:space`.

### 10 · Raccourcir l’accès à la première différence

- [x] **10** — À 1 366 × 850, rendre « Comparer les fichiers » visible au chargement. Après calcul, proposer un accès direct au premier écart et permettre de replier les entrées sans perdre les fichiers ou les réglages. À 375 px de large, rendre le détail accessible sans traverser les deux panneaux source. Préserver la sélection au changement de vue.

**Validation** — tester au clavier, à 200 % de zoom et aux deux dimensions ci-dessus. Vérifier absence de débordement horizontal de la page, focus visible, retour aux entrées et annonce des résultats. Lancer `test:browser` et `test:accessibility`. Ne pas déplacer automatiquement le focus vers un résultat en cas d’erreur ou d’annulation.

## Phase 3 · Décider si la version locale est prête

### 11 · Rejouer la suite et les mesures

- [x] **11** — Repartir des sources finales et exécuter R, W, V, S puis T sur Chromium, Firefox et WebKit. Pour T, définir `BROWSER` successivement à `chromium`, `firefox` et `webkit`. Noter le nombre réel de scripts réussis par moteur. Inclure les nouveaux tests dans `package.json`. Vérifier localement, sur une copie de travail, qu’un échec volontaire du lanceur remonte un code non nul et que son serveur est fermé. Retirer la simulation.

**Contrôle de bout en bout** — charger l’exemple, retrouver un seul produit A déplacé de 1 à 3 et un prix passant de 10 à 12. Vérifier les trois rapports. Fusionner les deux opérations et recomparer la copie à la cible. Attendre zéro écart, zéro ambiguïté et des originaux inchangés. Pour 01, 04, 06 et 08, vérifier la concordance entre dossier, détail et rapports.

| Mesure | Décision attendue |
|---|---|
| `benchmark:browser` | Deux fichiers de 10 000 000 octets, 1 235 prix exacts, médiane ≤ 2 s jusqu’aux deux extraits navigables |
| `benchmark:unkeyed` créé en 03 | Comparatif avant/après à chaque taille. Objectif supplémentaire proposé, médiane ≤ 2 s à 80 000 enfants sur le Mac de référence. Signaler séparément tout dépassement. |
| `benchmark:navigation` et `benchmark:scenarios` | Sur 100 sélections, 95ᵉ centile ≤ 100 ms jusqu’aux deux extraits corrects, y compris sur une seule ligne |
| `test:cancellation` et `test:progress` | Mesurer séparément lecture, calcul et préparation des extraits. Retour des commandes en moins de 1 s et aucun résultat tardif après relance. Une annulation immédiate seule ne valide pas les trois phases. |
| `benchmark:memory` | Pic sur cinq comparaisons, arbre, exports, puis remplacement des sources. Distinguer les mesures du navigateur entier. |
| `benchmark:doctype`, `benchmark:xpath`, `benchmark:merge` et `benchmark:xsd` | Comparer les résultats attendus et noter séparément les coûts spécialisés. Ajouter une mesure de clé composée. |

**Contrôles à consigner séparément** — rejouer la charge sur une seconde machine moins puissante. Vérifier dans Safari réel le dépôt, les dossiers, les exports et le XSD. Avec VoiceOver, vérifier les annonces de progression, d’erreur, d’annulation et de conflit. Si ces moyens manquent, préciser les contrôles en attente et passer au bilan local. WebKit automatisé ne suffit pas à valider Safari.

### 12 · Clore le bilan et préparer la reprise

- [x] **12** — Inscrire dans [RESULTATS.md](benchmarks/RESULTATS.md) les durées, le matériel, les versions, les données et le protocole. Documenter dans le [README](README.md) les comportements modifiés. Réconcilier les cases et le journal de [PLAN_LUNA.md](PLAN_LUNA.md), en particulier 02, 07, 08, 09, 13 et 16 à 22, puis actualiser [PLAN.md](PLAN.md) selon les preuves. Fermer le serveur démarré pour la mission. Vérifier `git diff --check` et `git status --short`.

**Bilan attendu** — lister les défauts reproduits puis corrigés, les contrôles réussis, les limites et la première action restante. Si la fusion produit une copie incorrecte, si un chemin vise le mauvais nœud ou si un contrôle obligatoire reste ouvert, ne pas qualifier la version de stable. La clôture du bilan local ne vaut pas validation d’une publication.

## Journal de reprise

Ajouter une ligne par étape et par tentative bloquée. Remplacer la ligne initiale au démarrage. En cas d’interruption, relire la dernière preuve et vérifier l’état des fichiers avant de reprendre.

| Étape | État | Test et résultat avant | Résultat après ou blocage | Prochaine action |
|---|---|---|---|---|
| 00 | Validée | HEAD `607c7cf`; Node 26.13.1, npm 11.20.0, Rust/Cargo 1.101.0; macOS arm64, Chromium headless; R 52/1 ignoré puis 54/1 ignoré; W, V et build réussis; T 24/24 scripts; `benchmark:browser`: 10 000 000 octets, 123 455 éléments, 1 235 différences, 834/817/816/817/817 ms (médiane 817 ms) | Référence établie; copie locale isolée, pas de publication | Corriger 01 |
| 01 | Validée | Le test échouait : ajout après commentaire produisait `/r/node()` plus `/r/b[1]` | Comparaison fondée sur le contenu ordonné des enfants appariés; 54 tests Rust passent, `test:outside-root` passe | Corriger 02 |
| 02 | Validée | Le test navigateur reproduisait la copie `a → b → commentaire` au lieu de `a → commentaire → b` | Fusion partielle et inverse relues par DOMParser; suite `test:merge-structure`, `test:merge-moves`, `test:merge-mixed`, `test:merge-outside` et `test:merge-permutations` passe | Mesurer 03 |
| 03 | Validée | Médianes avant 04, cinq essais : 10k 850.1 ms; 20k 1 350.8 ms; 40k sans clé 2 851.8 ms; 80k sans clé 9 870.6 ms; 40k avec clé 848.3 ms | Deux fichiers de 10 000 000 octets; une seule différence `/r/@v` et extraits vérifiés à chaque essai | Optimiser et remesurer 04 |
| 04 | Validée | Exclusion des premiers `b` faisait apparaître `/r/b[1]/@v`, qui visait le mauvais élément | Test pré-correction échoué; test corrigé et suite Rust 54/54; `test:xpath-exclusions` et `test:merge-structure` passent. Après cinq essais: 10k 336.5 ms; 20k 849.8 ms; 40k sans clé 851.6 ms; 80k sans clé 837.3 ms; 40k avec clé 844 ms | Vérifier les chemins source/destination (05) |
| 05 | Validée | Vérification XPath des chemins avant/après, racine renommée, namespace avec préfixes différents et clé contenant les deux guillemets | `test:paths`, `test:cross-parent`, `test:merge-cross-parent`, `test:composite-keys`, `test:report` réussis; chemin destination présent pour les modifications et déplacements | Contrôler les exclusions de fusion (06) |
| 06 | Validée | Régression de fusion avec exclusion sans lien et exclusions touchant un ajout, ses descendants ou attributs, puis une suppression | `test:merge-xpath`, `test:merge`, `test:merge-structure`, `test:xpath-exclusions` réussis; fusion permise hors branche exclue et bloquée si données exclues à copier/supprimer | Sécuriser les exports (07) |
| 07 | Validée | Le marqueur confidentiel apparaît dans le contexte par défaut; test d’export avec option sans extraits | `test:report`, `test:result-summary`, `test:candidates` réussis sur JSON/XML/HTML; contextes et aperçus retirés, chemins et valeurs conservés | Harmoniser les statuts DTD (08) |
| 08 | Validée | DTD externe identique et modifiée, individuellement et en dossier | `test:doctype`, `test:directories`, `test:result-summary`, `test:xpath-exclusions` réussis; résultat sous réserve avec « DTD non évaluée », zéro puis une opération, exports concordants | Ajouter offsets fichier (09) |
| 09 | Validée | Tests UTF-8 avec et sans BOM, des deux côtés; texte collé sans décalage fichier; ligne 3 et extraits vérifiés | `test:long-lines`, `test:candidates`, `test:xml-tools`, `test:merge-mixed` réussis; offsets bruts ajoutés sans modifier les offsets de surlignage | Raccourcir la relecture (10) |
| 10 | Validée | Vérification 1366×850, 375×790, zoom simulé 200 %, navigation clavier et sélection entre vues | `test:first-difference`, `test:accessibility` réussis; bouton premier écart, replis sans perte et détails accessibles sur petit écran | Rejouer la suite finale (11) |
| 11 | Validée | R: 55 passés, 1 ignoré; W et V réussis; 30 scripts T sur chacun de Chromium, Firefox et WebKit | Test structurel corrigé: assertions d’alerte n’attendent plus un élément absent. E2E complet réussi. Annulation synchronisée mesurée dans les trois phases sur trois moteurs (<41 ms, zéro résultat tardif). Échec simulé: code 1 et port local fermé. Deux premières tentatives du benchmark composé ont révélé des assertions de test; script corrigé et cinq passages réussis. Mémoire mesurée avec comparaisons, arbre, trois exports et remplacement. Catalogue 1 235 différences, médiane 1 330 ms; 80k sans clé 842.9 ms; clé composée 842.0 ms; navigation P95 68.7 ms | Documenter les mesures et fermer le serveur (12) |
| 12 | Validée | README, RESULTATS, PLAN, PLAN_LUNA et ce journal; `git diff --check`, `git status --short` | Documentation actualisée, limites matérielles notées, aucun déploiement; serveur 4173 arrêté; changements copiés dans le dépôt local | Reprise possible sur les vérifications manuelles restantes |

## Reprise après revue

Les validations du journal précédent décrivent la première campagne. Les constats ci-dessous les complètent et priment pour la décision de publication.

| Étape | Avant correction | Après correction |
|---|---|---|
| 01, 02 | Le test navigateur reproduit deux écarts pour une permutation après commentaire, deux copies mal ordonnées et deux faux conflits en insertion finale. | Permutation seule, ordre des commentaires et instructions, ajouts hétérogènes réussis. Les 35 permutations passent aussi. |
| 05, 06 | Le XPath de la modification retourne 0 et 1 au lieu de 1. Exclure /r/@secret bloque à tort ajout et suppression. | Le deuxième b est sélectionné seul. Les deux opérations respectent l’attribut racine, les descendants exclus restent protégés. |
| 07, 10 | Le XML exporté contient « undefined ». Après repli, charger un exemple ou réutiliser la copie masque la commande de comparaison. | Aucun champ candidat absent sérialisé. Les entrées réapparaissent dans les deux parcours. |
| 09 | La couverture U+00A0 manquait. | Les nouveaux contrôles de formatage et de fusion passent sur la base de départ pour le caractère littéral et la référence numérique avec xml:space. |
| 11 | Les assertions attendaient une alerte absente durant 31,7 et 62 s. | Même contrôle avec lecture immédiate des alertes après apparition du résultat ou de l’erreur, 1 et 2 s sur Chromium. |
| 03, 04 | Le benchmark sans clé vérifiait les extraits sans contrôler le détail de la modification. | À chaque passage, le test vérifie le type, le chemin `/r/@v`, puis les valeurs 1 et 2. À 80 000 enfants, la médiane des cinq passages après le premier est de 846,7 ms. |
| 10 | Le titre, les exports et le détail étaient mêlés à la gestion des entrées. | Composants isolés dans `src/Results.tsx`. Filtrage mémorisé et commande du premier écart masquée en l’absence de résultat. |
| 11 | Les 21 téléchargements consécutifs du nouveau test de dossiers provoquaient une expiration sur Chromium, reproduite deux fois. | Les groupes de trois rapports sont espacés sur Chromium. Les 14 cas de `test:review` réussissent sur les trois moteurs, sans retirer d’assertion. |
| 11 | Deux nouveaux tests moteur en échec avant correction. | 57 tests Rust réussis, une mesure ignorée. WebAssembly, TypeScript et compilation réussis. Les 31 scripts passent sur Chromium, Firefox et WebKit. Les trois phases d’annulation suivies d’une relance sont vérifiées sans résultat tardif. |
| 12 | Les cases de Luna et les chiffres du plan étaient décalés par rapport au journal. | [Plan](PLAN.md), [journal Luna](PLAN_LUNA.md), README et [mesures](benchmarks/RESULTATS.md) actualisés. Aucune publication. |

## Deuxième revue · corrections locales

Avant modification, les 14 scénarios de la première revue passaient et les 13 nouvelles reproductions échouaient sur Chromium. Trois tests Rust supplémentaires échouaient aussi. Un dernier scénario vérifie la protection d’une exclusion lors d’une fusion partielle.

| N° | Reproduction | Correction et contrôle |
|---|---|---|
| 1 | Un changement de parent et un ajout destinés au même intervalle inversaient `y` et `x`. | Tri commun des deux opérations par position cible. Copie relue puis recomparée avant un repère, après un repère et sans frère existant. |
| 2 | En excluant `/r/*[2]`, l’ajout de `b` après `secret` déplaçait ce dernier et laissait deux écarts. | Les éléments exclus servent de repères. Une première tentative refusait encore l’ajout final. La vérification des frères visibles est corrigée. Un changement des nœuds exclus après sélection partielle entraîne un refus explicite. |
| 3 | Le texte `x&#13;y` devenait `x` puis un saut de ligne et `y` à la relecture. | Sérialisation commune à la fusion et au formatage. Le fichier téléchargé et le XML formaté réutilisé sont analysés pour contrôler le caractère 13. |
| 4 | Déplacer un espace autour de `<a/>` ne produisait aucun écart sous `xml:space="preserve"`. | Position prise en compte, y compris par héritage et lorsque l’indentation est comparée. Test dans les deux sens et contrôle de la copie. |
| 5 | Une tabulation littérale dans un attribut était confondue avec `&#9;`. | Normalisation des caractères littéraux avant résolution des références, en conservant les positions dans le fichier original. Les valeurs sont contrôlées dans le détail et dans la copie. |
| 6 | Une modification ou suppression de commentaire ignoré bloquait un ajout indépendant. | Les commentaires ignorés ne servent plus de repères obligatoires. La copie garde le commentaire de départ. |
| 7 | La recherche d’une instruction renvoyait `node()[1]`, qui pouvait sélectionner un élément. | Les chemins utilisent `processing-instruction()[n]`. Chaque chemin est réévalué pour vérifier l’identité du nœud dans le prologue, la racine et l’épilogue. |

La première suite complète a révélé un double comptage avec `xml:space="preserve"` lors d’une permutation entre deux positions déjà espacées. Un test Rust a reproduit deux opérations au lieu d’une. La correction distingue la position des espaces de l’identité des éléments. Les tests vérifient un seul déplacement si les espaces restent identiques et deux opérations si un espace est aussi modifié.

Les quatre suites `test:xml-tools`, `test:xpath-exclusions`, `test:xsd` et `test:merge` limitent leurs requêtes au port 4173. L’essai du dernier build sur le port 4183 a été refusé par ces contrôles. Les quatre suites ont été rejouées sur le même build au port 4173 avec succès sur les trois moteurs, sans modification des règles réseau.

**Bilan de la deuxième revue** — 61 tests Rust réussis, une mesure ignorée. WebAssembly reconstruit, vérification TypeScript et compilation réussies. Les 31 scripts passent sur chacun des trois moteurs après reprise des quatre contrôles réseau. Les 28 cas de `test:review` sont inclus. La médiane du catalogue de deux XML de 10 Mo est de 1 329 ms, avec les 1 235 changements attendus. Aucune publication.

## Troisième revue · corrections locales

Sur la version de départ, les neuf nouvelles reproductions Chromium et quatre tests Rust ont échoué. Les neuf reproductions couvrent les huit anomalies, avec un cas par côté pour l’exclusion XPath.

| N° | Constat reproduit | Correction et preuve |
|---|---|---|
| 1 | Le comparateur confondait le balisage produit par `&#60;a/&#62;` dans une entité et du texte littéral. | Les références numériques sont interprétées à la déclaration. Le balisage produit est refusé avec un message explicite. Tests complémentaires sur les références nommées, les tabulations et les retours chariot. |
| 2 | La valeur d’entité `a > b` provoquait une erreur « Texte hors de la racine ». | Le moteur utilise les limites du DOCTYPE lues par `xmlparser`. Les tests vérifient l’égalité avec le texte équivalent, la détection d’un changement, le prologue et les positions UTF-8. |
| 3 | Les valeurs CR et LF devenaient identiques à la relecture de l’export HTML. | Le rapport préserve le caractère 13 et distingue visuellement CR et LF. Le test lit les cellules du fichier téléchargé. |
| 4 | Exclure `/r/audit` dans une seule version bloquait l’ajout de `b` entre `a` et `c`. | Les éléments exclus sans correspondant ne servent plus de repères obligatoires. Dans les deux sens, la copie conserve les exclusions de départ et sa comparaison à la cible donne zéro écart. |
| 5 | Une permutation après un commentaire fixe et entre des espaces préservés comptait deux fois. | Les espaces conservent leurs positions dans chaque intervalle délimité par les commentaires et instructions. Le déplacement compte une fois. Une modification réelle des espaces reste distincte. |
| 6 | L’URI `https://example.org/@v` empêchait de fusionner la valeur de l’attribut qualifié `k`. | La fusion reconnaît l’étape XPath complète de l’attribut. La copie est relue par URI et nom local. |
| 7 | Un groupe ambigu exposait `/r/{urn:one}x`, inutilisable en XPath. | Les trois causes d’ambiguïté utilisent `Q{URI}nom`. Les tests vérifient les deux candidats dans chaque original et le chemin de destination après renommage de la racine. |
| 8 | Après pagination, le premier écart restait sélectionné mais les deux extraits commençaient toujours à la ligne 41. | La commande réinitialise les fenêtres source, leur défilement et la sélection de candidat. Les deux balises sont de nouveau surlignées. |

Deux contrôles supplémentaires ont échoué sur la première correction du point 4. Une répétition exclue en plus bloquait encore un ajout, et une position exclue changeant de nom pouvait produire un doublon. Le moteur tient désormais compte des effectifs des éléments exclus et refuse les repères incompatibles.

**Bilan de la troisième revue** — 65 tests Rust réussis, une mesure ignorée. WebAssembly reconstruit, vérification TypeScript et compilation réussies. Les 31 scripts passent sur Chromium, Firefox et WebKit, dont les 39 scénarios de `test:review`. Sur 22 exemples avec entités internes, les valeurs du moteur WebAssembly concordent avec celles d’ElementTree. Pour deux fichiers de 10 Mo chacun, les [mesures](benchmarks/RESULTATS.md) donnent une médiane de 1 334 ms sur le catalogue avec extraits et de 649 ms sur le cas DOCTYPE jusqu’au résumé. Aucune publication.

## Quatrième revue · corrections locales

Avant correction, les neuf nouvelles reproductions Chromium et les six nouveaux tests Rust ont échoué. Les 65 tests Rust précédents passaient. Deux contrôles complémentaires ont ensuite porté sur les branches typées et les permutations multiples.

| N° | Constat reproduit | Correction et preuve |
|---|---|---|
| 1 | La fusion de `xsi:type="p:string"` perdait la déclaration de `p`. Deux types de même préfixe liés à des URI différentes paraissaient identiques. | Comparaison par URI et nom local. La fusion conserve les liaisons, traite les conflits de préfixes et relit les types. Sur les trois moteurs, les originaux et la copie passent le même XSD. La comparaison de la copie avec la cible donne zéro écart. Tests de branches ajoutées et déplacées avec un type hérité. |
| 2 | Sous une racine avec espace par défaut, un XPath visait le mauvais frère après `xmlns=""`. | Les chemins du rapport et de la recherche utilisent `Q{}x` quand nécessaire. Les deux chemins retrouvent leur propre attribut. Chaque exclusion laisse uniquement l’autre différence. |
| 3 | Un retour chariot dans la clé XPath pouvait viser la clé contenant un saut de ligne. | Les caractères CR, LF et tabulation sont exprimés par leur code. Le chemin exporté est vérifié dans la recherche et les exclusions. |
| 4 | Déplacer `b` avant `a` déplaçait aussi l’espace final dans la copie. | La permutation conserve les positions des espaces entre frères. La copie stricte donne zéro écart. Un deuxième cas contrôle plusieurs mouvements, un commentaire, des espaces, une tabulation et des sauts de ligne. |
| 5 | Une entité vide et un CDATA vide produisaient chacun une différence. | Le moteur n’ajoute plus de texte vide. Le test Rust vérifie aussi qu’un espace réel reste significatif dans une feuille. |
| 6 | Une instruction franchissant le DOCTYPE n’était pas détectée. | Le DOCTYPE commun sert de repère dans le prologue. Le test vérifie l’écart unique et les deux positions de l’instruction. Les commentaires ignorés restent exclus. |
| 7 | Un DOCTYPE avec fins de ligne CRLF apparaissait différent de sa version LF. | La comparaison normalise les fins de ligne. L’import par fichier vérifie CRLF et LF. Le moteur vérifie aussi CR seul, les positions en octets et les vraies différences de déclaration. |

**Bilan de la quatrième revue** — 71 tests Rust réussis et une mesure ignorée. WebAssembly reconstruit, vérification TypeScript et compilation réussies. Les 31 scripts, dont les 50 scénarios de `test:review`, passent sur chacun des trois moteurs Chromium, Firefox et WebKit. Pour deux fichiers de 10 Mo chacun, les [mesures](benchmarks/RESULTATS.md) donnent une médiane de 1 320 ms avec extraits sur le catalogue et de 633 ms jusqu’au résumé du cas DOCTYPE. Aucune publication.

## Cinquième revue · corrections locales

Avant correction, les sept reproductions de la revue échouaient dans Chromium, tout comme les quatre nouveaux tests Rust. Les 71 tests Rust précédents passaient. Les cas de comparaison et de fusion s’appuient sur les fichiers originaux, la copie produite et, lorsqu’il y a lieu, une nouvelle comparaison de cette copie avec la cible.

| N° | Constat reproduit | Correction et preuve |
|---|---|---|
| 1 | Un déplacement entre parents suivait `code` dans un sens et `id` dans l’autre. | Le moteur regroupe les correspondances incompatibles avant de choisir un déplacement. Un seul groupe « À vérifier » contient tous les candidats dans les deux sens. Aucun de ces candidats n’est fusionnable automatiquement. Les tests contrôlent aussi les choix manuels de clé et le cas où les deux clés concordent. |
| 2 | Supprimer le dernier enfant d’un parent indenté laissait du texte résiduel. | L’indentation devenue inutile est retirée quand la cible est vide et que l’indentation est ignorée. La suppression et l’ajout inverse donnent chacun zéro écart après fusion. |
| 3 | En mode strict, un ajout se plaçait du mauvais côté d’un espace. | La fusion reçoit le réglage d’indentation et respecte les positions des espaces quand la structure le permet. Ajout et suppression contrôlés dans les deux sens. |
| 4 | `<?xml?>` dans le contenu passait pour une déclaration et disparaissait du résultat. | Le moteur refuse la cible réservée `xml` sans distinction de casse dans les instructions de traitement. La vraie déclaration initiale et `xml-stylesheet` restent acceptées. |
| 5 | L’exclusion XPath du seul enfant transformait l’indentation en texte. | L’exclusion conserve la distinction entre indentation et texte de feuille. Tests sur XPath, exclusion par nom, mode strict, espace insécable, contenu mixte et `xml:space`. |
| 6 | Les séparateurs des instructions de traitement différaient après réécriture. | Les espaces de séparation entre cible et données sont normalisés. Les espaces internes et finaux des données restent significatifs. Fusion vérifiée dans les deux sens, dans la racine et le prologue. |
| 7 | La fusion refusait de réparer le préfixe manquant d’un `xsi:type`. | Le contrôle accepte la valeur source non résolue pour son remplacement. Le type cible doit être résolu. La copie réparée est relue et comparée, le sens inverse est refusé. |

Deux tests complémentaires ont d’abord échoué sur la première correction du point 3. La fusion d’un ajout seul conserve maintenant un changement d’espaces non sélectionné dans sa position de départ. La sélection complète applique les deux intervalles d’espaces avec l’ajout. Un contrôle local supplémentaire des workers compilés a couvert 5 120 insertions et suppressions de 1 à 5 frères, dans les deux sens et les deux modes d’indentation. Chaque copie a été recomparée avec zéro écart.

**Bilan de la cinquième revue** — 75 tests Rust courants et la mesure native sur 10 Mo ont réussi (`cargo test --manifest-path wasm/Cargo.toml --locked -- --include-ignored`). WebAssembly reconstruit, vérification TypeScript et compilation réussies. Les 31 scripts passent sur Chromium, Firefox et WebKit, soit 93 exécutions. Les 60 cas de `test:review` passent sur chaque moteur.

La fusion ne réécrit que les intervalles dont le texte change. Sur la paire de fichiers de 10 Mo avec 30 000 éléments séparés par des sauts de ligne, la médiane passe de 2 045 ms à 751 ms. Le cas compact passe de 658 à 701 ms. Les six copies finales correspondent exactement à la cible. Les [mesures](benchmarks/RESULTATS.md) distinguent le temps de fusion du temps de comparaison. Aucune publication.

## Sixième revue · corrections locales

Les neuf constats ont été reproduits sur la version locale de départ. Les 17 premiers scénarios ajoutés à [test:review](tests/review.mjs) ont échoué sur Chromium avant correction. Le nouveau test Rust a également échoué sur le CR final de CRLF. Quatre essais navigateur supplémentaires couvrent l’insertion avant une exclusion, une clé composée, un ajout indépendant et des sections CDATA vides ou contiguës.

| N° | Constat reproduit | Correction et preuve |
|---|---|---|
| 1 | La permutation de deux frères avec `/r/x[1]` produisait deux exemplaires du même identifiant. | La prévisualisation signale le candidat exclu et sa position. Refus vérifié avec clé automatique, clé composée et sans clé, ainsi que pour une insertion avant le premier élément. Un ajout indépendant conserve le frère exclu de départ. Les deux originaux et la copie indépendante passent le schéma imposant des `xs:ID` uniques. |
| 2 | Un schéma imbriqué pouvait charger le fichier homonyme de la racine. | Le nom et le contenu du principal permettent de retrouver son dossier. Les trois variantes avec voisin, homonyme ou référence au parent rejettent `abc` et acceptent `12`. Deux chemins possibles interrompent la validation. |
| 3 | Le découpage de `abc` par CDATA provoquait une suppression fictive. | La recherche, les exclusions et la fusion utilisent des textes XPath contigus. La comparaison des originaux de la revue donne zéro écart. La fusion d’un ajout voisin conserve le CDATA original. |
| 4 | Un élément passant sous exclusion conditionnelle était supprimé ou dupliqué. | La fusion contrôle les frères exclus de l’autre document avant application. Le même identifiant sous `/r/x[@v="2"]` provoque un conflit dans les deux sens. Les branches indépendantes restent fusionnables. |
| 5 | Le même fichier choisi après collage laissait le contenu collé actif. | Le sélecteur est réinitialisé après acquisition du fichier. Le nom et le contenu effectivement comparé sont vérifiés après resélection du même chemin. |
| 6 | Le formatage introduisait des espaces autour d’un commentaire ou d’une instruction isolée. | L’indentation est réservée aux parents contenant au moins un élément. Les deux exemples sont restitués à l’identique. |
| 7 | Un tiret littéral et une absence se confondaient dans le rapport. | Le rapport HTML sans extraits, le détail et la vue unifiée distinguent le tiret, la chaîne vide et la valeur absente. JSON et XML conservent leurs représentations. |
| 8 | La vue unifiée restait sur la deuxième page après filtrage. | La pagination suit la sélection quand la liste change. La ligne sélectionnée redevient visible sur la série de 110 modifications. |
| 9 | Avec CR seul, l’extrait pouvait contenir tout le fichier. | Le moteur respecte CR, LF et CRLF. Sur les fichiers à quatre lignes de la revue, seul le texte de la deuxième ligne figure dans le contexte de départ des rapports JSON, XML et HTML. |

**Vérifications locales** — 77 tests Rust réussis, mesure native incluse. Reconstruction WebAssembly, vérification TypeScript et compilation réussies. Les 31 scripts passent sur Chromium 161.0.8219.4, Firefox 162.0.1 et WebKit 27.2, soit 93 exécutions, dont 81 scénarios de revue par moteur. Les validations des identifiants, les fichiers CDATA et les trois rapports du cas CR ont également été vérifiés séparément sur ces trois moteurs. Les [mesures de 10 Mo](benchmarks/RESULTATS.md) donnent une médiane de 1 330 ms pour le catalogue et de 649 ms pour le résumé avec DOCTYPE.

**Confidentialité locale, étape 21** — sur chaque moteur, intercepter les URL, en-têtes et corps des requêtes dans un contexte vierge. Placer un marqueur synthétique dans un attribut exclu par XPath, un XML mal formé, les références DTD et XSD et un fichier dont la comparaison est annulée. Enregistrer un profil, comparer, exporter sans extraits dans les trois formats, prévisualiser une fusion et contrôler aussi un XSD local valide. Les deux passages ont donné 20 requêtes sur Chromium, 20 sur Firefox et 25 sur WebKit par passage. Aucune requête externe ni trace du marqueur dans ces requêtes, les trois exports ou le stockage web. Le profil relu contient son nom et ses réglages uniquement. Le test local de chargement et d’actualisation sous `/xmlComparator/` passe sur les trois moteurs.

**À poursuivre** — Safari réel, VoiceOver, zoom manuel, charge sur les autres environnements et budget mémoire sur une seconde machine. Les contrôles GitHub Actions et du site distant attendent une autorisation de publication. Aucun envoi sur GitHub.
