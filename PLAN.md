# xmlComparator · Plan de stabilisation web

**Reprise après la sixième revue** — les neuf défauts reproduits sont corrigés localement. La fusion signale les conflits entre éléments visibles et exclus. La validation XSD retrouve le chemin du schéma principal et suspend la validation si ce chemin reste ambigu. Le [journal](PLAN_CORRECTIONS.md) détaille les cas et les vérifications. Les tests de régression sont dans [test:review](tests/review.mjs). Poursuivre les contrôles de publication encore ouverts, en particulier Safari, VoiceOver et les mesures sur une seconde machine. Aucun envoi sur GitHub.

[Application sur GitHub Pages](https://xmlcomparator.github.io/) · [Démarrage et tests](README.md) · [Mesures détaillées](benchmarks/RESULTATS.md) · [Ancien plan](https://github.com/xmlComparator/xmlComparator/blob/607c7cf633f936e4dd9b847d24795fb693574b72/PLAN.md)

## 1. Périmètre et état des lieux

La cible reste **deux XML de 10 000 000 octets chacun**, comparés localement dans le navigateur. Les originaux doivent rester intacts. L’application ne doit transmettre aucun document ni extrait à un serveur. Les profils enregistrent uniquement les réglages. L’application de bureau, la bibliothèque Java et les fichiers de plusieurs gigaoctets restent hors de cette feuille de route.

La révision de référence est `607c7cf`. Les cases incluent les corrections locales contrôlées depuis l’audit. Le [journal de correction](PLAN_CORRECTIONS.md) conserve les preuves avant et après intervention.

- [x] Import UTF-8 par fichier, dépôt ou collage. Exemple intégré, progression et annulation.
- [x] Comparaison structurelle en Rust et WebAssembly dans un worker. Clés automatiques, manuelles et composées, déplacements, candidats ambigus et certains changements de parent.
- [x] Vues côte à côte, unifiée et arborescence des différences. Filtres, clavier, extraits sur lignes longues et exports JSON, XML et HTML.
- [x] Profils locaux, exclusions par nom ou XPath, recherche XPath 3.1, formatage et comparaison récursive de dossiers.
- [x] Fusion sélective avec prévisualisation d’une copie et validation XSD 1.0 avec dépendances locales.
- [x] Comparaison des DOCTYPE simples et résolution limitée des entités internes textuelles. Une DTD externe reste non évaluée. La fusion, le formatage et la validation XSD refusent les XML avec DOCTYPE.
- [x] Construction et publication sur GitHub Pages par [GitHub Actions](.github/workflows/pages.yml).

### Vérifications de l’audit

La reconstruction WebAssembly, la vérification TypeScript et la compilation passent. Le moteur Rust compte 77 tests réussis en incluant la mesure native sur 10 Mo. Les 31 scripts `test:*` passent sur Chromium, Firefox et WebKit. Les 81 scénarios de revue comprennent les cas de fusion masquée, les schémas imbriqués, les sections CDATA, le contrôle des associations dans les deux sens, la recomparaison après fusion, la vérification XSD de la copie fusionnée, les fusions combinées, la conservation des retours chariot et la vérification des chemins XPath. Les sept paires du contrôle commun ont été relues en mode dossier et dans les trois formats d’export.

Sur Chromium 161 en local, le [catalogue de référence](benchmarks/browser-benchmark.mjs) compte 123 455 produits par fichier. Les cinq essais finaux sont de 1 327, 1 336, 1 330, 1 340 et 1 326 ms après un premier passage à 1 355 ms, médiane **1 330 ms** jusqu’au résultat et aux extraits source. Les 1 235 changements de prix sont vérifiés dans l’export JSON. Sur deux fichiers de 10 Mo avec DOCTYPE, la médiane est de 649 ms jusqu’au résumé des 1 000 changements. Les mesures par scénario et leurs limites sont détaillées dans [benchmarks/RESULTATS.md](benchmarks/RESULTATS.md).

## 2. P0 · Corriger les résultats trompeurs

Cas reproduits dans Chromium sur la version compilée, avec des documents synthétiques. Pour chaque ligne, ajouter d’abord un test qui reproduit le comportement actuel, puis le faire passer avec la correction. Rejouer aussi les cas dans les deux sens.

| Suivi | Reproduction et constat | Résultat attendu |
|---|---|---|
| A1 | Reproduit et corrigé. Une insertion après un commentaire produisait aussi un faux changement global `/r/node()`. | Un seul ajout; ordre des commentaires et éléments conservé dans la copie fusionnée. |
| A2 | Reproduit et corrigé avec instruction de traitement et commentaires ignorés. | Le déplacement de l’instruction reste signalé. |
| A3 | Reproduit et corrigé pour U+00A0, espaces significatifs, contenu mixte et `xml:space`. | Préserver les caractères hors espaces XML dans comparaison, formatage et fusion. |
| A4 | Reproduit et corrigé après changement de nom racine. | Les changements du nom, des attributs et du texte enfant sont détaillés. |

- [x] **A1–A2** — revoir l’ordre relatif des enfants, commentaires et instructions dans [le moteur](wasm/src/lib.rs) (`relevant_content`, `equivalent`, `fingerprint` et `compare_nodes`). Une insertion simple doit rester un seul ajout.
- [x] **A3** — partager la même définition des espaces d’indentation entre le moteur, le [formatage](src/toolsWorker.ts) et la [fusion](src/mergeWorker.ts). Tester aussi les fins de ligne LF, CRLF et CR avec les positions source d’origine.
- [x] **A4** — remplacer le retour anticipé silencieux sur changement de racine. Propager une éventuelle comparaison partielle aux dossiers et aux trois exports, y compris sans DTD.
- [x] **Contrôle commun** — `test:review` vérifie le titre, le détail, les compteurs, les chemins dans les trois exports et le statut du dossier pour A1 à A4. `test:doctype` et `test:directories` couvrent les documents incomplets.

## 3. P0 · Sécuriser la relecture et la fusion

Les parcours ci-dessous sont couverts par les tests de comparaison, de dossier et de fusion.

- [x] **B1 · Exclusions et copie.** La fusion refuse les ajouts et suppressions de branches contenant des données exclues. Un attribut exclu sur un ancêtre ne bloque plus une branche indépendante. L’avertissement sur les données des exports reste visible.
- [x] **B2 · Chemins.** Les positions XPath utilisent les rangs d’origine parmi les éléments de même nom. Lorsque l’exclusion d’un frère peut rendre une clé trompeuse, le rapport emploie le rang. Les chemins source et destination sont testés dans les originaux.
- [x] **B3 · Filtre et entrées.** Une nouvelle paire réinitialise le filtre. Après repli, charger un exemple ou réutiliser une fusion redonne accès aux entrées et à la commande de comparaison.
- [x] **B4 · DTD et XPath.** La recherche et les exclusions XPath refusent une DTD non évaluée. La comparaison simple conserve le motif d’incertitude sans télécharger la DTD.
- [x] **B5 · Statuts.** Le dossier utilise le résumé commun. Une DTD externe identique donne un résultat incomplet avec zéro opération confirmée. Un doublon ambigu reste à vérifier.

**Critère de passage** — A1 à B5 couverts par des tests automatisés. L’exemple intégré doit toujours indiquer un produit A concerné, déplacé de 1 à 3, avec son prix passé de 10 à 12, sans ajout ni suppression. Une fusion complète de cet exemple doit produire une copie comparable à la cible sans modifier les originaux.

## 4. P1 · Valider une version web stable

Commencer les tests automatiques dès les premières corrections. Les contrôles suivants conditionnent la recommandation de publier une version stable dans le périmètre actuel.

### Contrôles de publication

- [ ] **C1 · Couverture.** Le workflow découvre automatiquement les 31 scripts `test:*`. Les exécutions locales sont faites. Il reste à observer une exécution réelle sur GitHub Actions lors de la prochaine publication autorisée.
- [ ] **C2 · Navigateurs.** Rejouer les parcours principaux dans Chromium, Firefox et WebKit. Vérifier dans Safari lui-même le dépôt, les dossiers, la navigation, le téléchargement des trois rapports et la validation XSD locale. Consigner versions, machine et anomalies.
- [ ] **C3 · Accessibilité.** Compléter les tests automatiques par une relecture au clavier et avec VoiceOver. Vérifier l’annonce de la progression, de l’annulation, des erreurs, de la différence sélectionnée, des candidats et des refus de fusion. Vérifier le zoom à 200 % et les écrans étroits.
- [ ] **C4 · Confidentialité et livraison.** Le contrôle local avec un marqueur synthétique a réussi sur les trois moteurs pour XML, DTD, XPath, XSD, fusion, exports et annulation. Voir le journal de la sixième revue. Après publication, ouvrir le site à la racine `/`, actualiser et vérifier l’exemple, un export et le DOCTYPE sur des données synthétiques.

### Performance sur 10 Mo par fichier

Les seuils reprennent les objectifs du plan initial. Mesurer sur une version de production avec un premier démarrage séparé, puis cinq passages par scénario. Indiquer machine, navigateur, nombre de nœuds, profil, médiane et étendue. Publier les résultats dans [RESULTATS.md](benchmarks/RESULTATS.md).

| Mesure à valider | Critère de réussite |
|---|---|
| Comparaison de référence | Médiane ≤ 2 s du clic aux compteurs définitifs et aux deux extraits navigables. Les 1 235 prix attendus et leurs valeurs sont exacts. |
| Navigation | Sur 100 sélections, 95 % affichent les deux bons extraits en ≤ 100 ms. Inclure un XML sur une seule ligne. |
| Annulation | Retour des commandes en moins de 1 s pendant la lecture, le calcul et la préparation des extraits. Aucun résultat tardif après relance. |
| Cas limites | Vérifier les documents identiques, les doublons, les déplacements, une erreur en fin de fichier et les entités internes. Mesurer séparément le coût des clés composées, de XPath, de la fusion et du XSD. |

- [ ] **C5 · Mesures de bout en bout.** Le catalogue et la navigation attendent les bons extraits. Sur le M3 Max, la médiane du catalogue est de 1 330 ms, le 95ᵉ centile de navigation était de 67,5 ms lors de la campagne précédente. Rejouer les scénarios sur une seconde machine moins puissante et compléter les mesures de charge Firefox et WebKit.
- [ ] **C6 · Mémoire et gros résultats.** La campagne précédente incluait cinq comparaisons, l’arbre, les trois exports et le remplacement des sources. Le pic RSS de 2 100,2 Mio inclut tout le navigateur. Mesurer sur la seconde machine avant de fixer un budget.
- [x] **C7 · Optimisations guidées par les mesures.** La validation syntaxique passe par `check_xml` sans comparaison réflexive, et les empreintes de sous-arbre sont calculées une fois par document. Les exclusions XPath valident d’abord la DTD avec cette analyse unique, puis exécutent la comparaison réelle. La reconstruction de l’arbre, les filtrages répétés et la génération des rapports restent à examiner séparément si les mesures les désignent comme goulots.

**Décision de publication** — valider A et B, documenter les résultats C et les éventuelles limites restantes, mettre à jour le README, puis vérifier le déploiement. Maintenir les refus explicites pour toute construction non prise en charge. Les fonctionnalités ci-dessous peuvent être livrées séparément.

## 5. P2 · Compléter les fonctions existantes

Ordre proposé après stabilisation, avec priorité aux documents contenant un DOCTYPE.

| Lot | Travail restant | Exemple de validation |
|---|---|---|
| D1 · DOCTYPE | Annoncer les opérations indisponibles dès le chargement. Autoriser progressivement le formatage, la fusion et le XSD pour les déclarations simples, puis pour les entités internes maîtrisées. | Après formatage ou fusion, relire la copie et vérifier la déclaration, les références et les valeurs. Une DTD externe non fournie reste non évaluée. |
| D2 · Règles par chemin | Choisir le traitement des espaces, retours de ligne et décimaux exacts par chemin. Conserver les réglages dans les profils et les rapports. | `10.00` et `10` sont équivalents sur le prix configuré. Les identifiants `001` et `1` restent distincts. Aucune perte de précision sur les grandes valeurs. |
| D3 · Noms et attributs | Ajouter les options de comparaison des préfixes, des URI et de l’ordre des attributs. Prévisualiser les exclusions par nom et prévenir si une clé automatique disparaît. | Un changement de préfixe seul reste ignoré par défaut. Ignorer les URI doit signaler toute collision de noms locaux. |
| D4 · Association | Définir une clé par chemin et sa portée. Montrer les clés candidates, leur unicité et le recouvrement entre versions. Signaler les interprétations concurrentes d’un déplacement. | Quand `id` change mais que `code` reste stable, expliquer le choix actuel d’ajout et suppression et permettre de relancer sur `code`. Un doublon non résolu reste à vérifier. |
| D5 · Fusion complexe | Gérer les déplacements imbriqués, les repères déplacés et les sélections interdépendantes. Présenter les conflits avant de produire la copie. | Une sélection partielle conserve les valeurs de départ pour les changements non retenus. Une sélection complète prise en charge rejoint la cible. Refuser toute insertion ambiguë. |
| D6 · Relecture | Relier la recherche XPath aux lignes source, paginer au-delà des 100 premiers résultats, ouvrir la branche sélectionnée et proposer l’affichage des branches inchangées à la demande. | Atteindre le 101ᵉ résultat, passer d’une vue à l’autre et retrouver le bon nœud sans afficher tout le document. |
| D7 · Aide | Guide intégré en [français](https://xmlcomparator.github.io/?lang=fr#guide) et en [anglais](https://xmlcomparator.github.io/?lang=en#guide). Les résultats renvoient à la rubrique des clés ou du DOCTYPE. | `test:language` vérifie les neuf rubriques, les liens, l’affichage mobile, les rapports et la conservation de la sélection. |

Pour chaque nouvelle règle, tester sa désactivation, le rechargement d’un ancien profil, la comparaison en dossier et la cohérence des trois formats d’export. Conserver les réglages actuels par défaut.

## 6. À étudier séparément

- **DTD avancées** — évaluer les attributs par défaut, entités paramètres et entités contenant du balisage. Étudier les DTD fournies localement, sans téléchargement automatique. Conserver des limites de taille, de profondeur et de travail.
- **Autres encodages et XSD 1.1** — décider à partir de cas d’usage réels. D’ici là, afficher les limites actuelles.
- **Dossiers** — évaluer l’intérêt d’un rapport global exportable et de filtres par statut après harmonisation des compteurs.

**Point de reprise** — voir [le journal de correction local](PLAN_CORRECTIONS.md). Aucune évolution D ni publication ne fait partie de cette stabilisation.
