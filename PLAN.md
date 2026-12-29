# xmlComparator — Application web sur GitHub Pages

## Livraison web initiale et suite

La mise en ligne vise la version actuelle et ses limites documentées. Elle permet la comparaison locale de fichiers XML, les vues et exports, les profils, les dossiers, une fusion sélective et la validation XSD 1.0. Les scénarios principaux ont été testés sur des paires de 10 Mo dans Chromium, Firefox et WebKit. Les résultats restent à examiner lorsque des associations sont signalées comme incertaines.

Les travaux suivants restent au plan après la mise en ligne :

- [ ] Ajouter les règles par chemin pour la normalisation des espaces et la comparaison exacte des décimaux, ainsi que les options prévues pour les préfixes, les URI et l’ordre des attributs.
- [ ] Étendre et vérifier l’association et la fusion des structures complexes. Les opérations ambiguës ou non prises en charge restent bloquées.
- [ ] Vérifier Safari lui-même et réaliser une revue manuelle avec lecteur d’écran. L’automatisation distante de Safari est actuellement désactivée sur la machine de test.
- [ ] Compléter les mesures sur d’autres documents et machines, notamment la mémoire et les scénarios complexes.
- [x] Vérifier la première exécution GitHub Actions réussie et le site Pages publié.
- [ ] Étendre la prise en charge des DTD, notamment la fusion, le formatage, la validation XSD et les entités contenant du balisage, sans accès aux ressources externes.

La version actuelle accepte les XML UTF-8 et les déclarations DOCTYPE avec entités internes textuelles. Les DTD externes et les attributs par défaut ne sont pas évalués. La validation XSD cible XSD 1.0 et ne prend pas encore les documents avec DOCTYPE. La version web ne certifie pas l’égalité de tous les documents XML complexes.

**Première livraison** — comparer deux fichiers XML de **10 Mo chacun** dans le navigateur, comprendre les écarts et naviguer entre eux sans bloquer la page.

## 1. Périmètre du lancement

L'utilisateur ouvre le site, dépose deux XML ou colle leur contenu et lance la comparaison. Il peut distinguer les ajouts, suppressions, modifications et déplacements, puis remonter à la ligne concernée dans chaque fichier. Tout le traitement se fait sur son appareil. Les documents restent en mémoire le temps de la comparaison.

**Cible de performance** — 10 Mo par fichier, soit 20 Mo de données source pour la paire. Cette taille sert à valider l'expérience de bout en bout, du clic sur « Comparer » à la navigation dans les résultats. Elle ne constitue pas une limite de sélection. Les temps visés en section 7 restent à mesurer.

**Priorités** — précision, vitesse, expérience utilisateur, mémoire, confidentialité, facilité d'intégration et de maintenance. Si la comparaison échoue ou est annulée, l'outil préserve les originaux et indique que le résultat est incomplet.

Seule l'application web est planifiée. L'application de bureau, la distribution d'une bibliothèque et le traitement de fichiers de plusieurs gigaoctets sont reportés sans échéance.

## 2. Un exemple qui sert de test d'acceptation

Avant

```xml
<catalogue>
  <produit id="A" prix="10"/>
  <produit id="B" prix="20"/>
  <produit id="C" prix="30"/>
</catalogue>
```

Après

```xml
<catalogue>
  <produit id="B" prix="20"/>
  <produit id="C" prix="30"/>
  <produit id="A" prix="12"/>
</catalogue>
```

**Résultat attendu** — un produit concerné, deux changements. Le produit A passe de la première à la troisième position et son prix passe de 10 à 12. B et C conservent leur ordre relatif. Aucun ajout ni suppression. Le détail indique la clé retenue, les deux positions et le chemin de l'attribut.

Si plusieurs produits portent le même identifiant et qu'aucune autre information ne les distingue, le comparateur affiche les candidats à vérifier. Dès la première version, l'utilisateur peut choisir un autre attribut unique et relancer la comparaison. Les clés composées, par exemple le couple référence et magasin, viendront avec les profils.

## 3. Maquettes de la première version web

### Ouverture

```text
xmlComparator                                      [Exemple]  [Aide]

  Version de départ                     Nouvelle version
  ┌───────────────────────────────┐     ┌───────────────────────────────┐
  │  Déposer un fichier XML       │     │  Déposer un fichier XML       │
  │  [Choisir]  [Coller du XML]   │     │  [Choisir]  [Coller du XML]   │
  └───────────────────────────────┘     └───────────────────────────────┘
  Clé  [Détection automatique ▾]            [Ignorer l'indentation ✓]

  Traitement local sur cet appareil                        [Comparer]
```

### Relecture du résultat

```text
catalogue-v1.xml  →  catalogue-v2.xml                  [Exporter en JSON]
1 élément concerné    ↕ 1 déplacement    ~ 1 modification    ? 0 à vérifier

[Côte à côte]   [Différences seules]    [Filtrer ▾]       [↑] 1 sur 2 [↓]
─────────────────────────────────────┬──────────────────────────────────────
  1  <catalogue>                     │  1  <catalogue>
↕ 2    <produit id="A" prix="10"/>   │     → ligne 4
  3    <produit id="B" prix="20"/>   │  2    <produit id="B" prix="20"/>
  4    <produit id="C" prix="30"/>   │  3    <produit id="C" prix="30"/>
       ← ligne 2                     │↕ 4    <produit id="A" prix="12"/>
  5  </catalogue>                    │  5  </catalogue>
─────────────────────────────────────┴──────────────────────────────────────
~ /catalogue/produit[@id='A']/@prix      10 → 12       [Voir les deux lignes]
  Association par @id unique dans /catalogue              [Modifier la règle]
```

Les deux panneaux défilent ensemble. Les flèches et les raccourcis clavier permettent de passer d'un changement au suivant. Chaque déplacement relie ses deux extrémités. Les symboles et libellés complètent les couleurs. Dans une version ultérieure, l'arbre permettra de replier les branches inchangées. La vue unifiée regroupe l'ancien et le nouveau contenu. La vue source reste accessible même si la présentation est réindentée.

## 4. Règles de comparaison

La première version propose la détection automatique des clés, le choix manuel d'un attribut et une option pour ignorer l'indentation entre éléments. Elle conserve les espaces dans le contenu mixte et respecte `xml:space="preserve"`. Les autres réglages du tableau seront ajoutés avec les profils. Le rapport indique les règles actives.

| Sujet | Comportement proposé | Réglage disponible |
|---|---|---|
| Ordre des éléments | Signaler les déplacements | Portée des clés et règles par chemin |
| Texte et espaces | Préserver le texte, y compris les espaces mixtes et `xml:space="preserve"` | Ignorer l'indentation seule, les retours de ligne ou normaliser les espaces sur les chemins choisis |
| Attributs | Ignorer leur ordre | Montrer aussi les changements d'ordre dans la vue source |
| Commentaires | Signaler les changements | Ignorer les commentaires |
| Espaces de noms | Comparer URI et nom local, ignorer le choix du préfixe | Signaler les préfixes ou ignorer les URI avec avertissement en cas de collision |
| Balises, attributs et chemins | Tout inclure | Exclure par nom qualifié ou XPath, avec aperçu du nombre de correspondances |
| Valeurs numériques | Conserver la forme textuelle | Comparer les décimaux exactement sur les chemins choisis, sans convertir les identifiants en nombres |

Chaque règle indique sa portée. Une exclusion qui retire un champ d'identification doit être signalée avant le calcul. Un XPath non pris en charge produit une erreur explicite. La version et les fonctions XPath disponibles seront documentées et testées. La recherche et les exclusions utiliseront le même moteur de sélection.

### Comment associer deux éléments

1. Analyser les deux sources dans un traitement en arrière-plan. Conserver les positions d'origine, le parent, le rang, le nom qualifié et les valeurs nécessaires aux clés.
2. Appliquer en priorité les clés déclarées, simples ou composées, avec une portée explicite. Contrôler leur présence et leur unicité des deux côtés.
3. En mode automatique, évaluer les identifiants candidats par groupe d'éléments. Vérifier leur unicité, leur recouvrement entre versions et la cohérence des autres champs. Afficher la raison du choix et permettre de le remplacer.
4. Regrouper les sous-arbres par empreinte calculée selon le profil actif. Vérifier le contenu avant de conclure à l'égalité. En présence de doublons, conserver les quantités et éviter d'inventer une identité.
5. Pour les frères associés, rechercher une plus longue sous-suite croissante de leurs anciens rangs dans le nouvel ordre. Une insertion en tête ne doit pas produire une cascade de déplacements. Signaler les cas où plusieurs interprétations sont possibles. Un changement de parent demande une identité fiable au-delà du parent initial.
6. Comparer les valeurs des éléments associés, même après déplacement. Limiter les recherches par similarité aux groupes plausibles. Si la limite est atteinte, rendre les éléments non résolus visibles avec leur motif.

Chaque changement comporte un type, les chemins et positions des deux côtés si disponibles, les valeurs avant et après, la règle utilisée et son éventuelle ambiguïté. Distinguer les compteurs d'éléments et d'opérations. Séparer « identiques selon le profil », « différences », « à vérifier », « annulé », « incomplet » et « erreur ».

## 5. Architecture web

| Composant | Choix proposé | Rôle |
|---|---|---|
| Comparaison XML | Rust compilé en WebAssembly, lecteur quick-xml à évaluer | Analyser les deux documents, indexer les clés et associer les éléments |
| Traitement en arrière-plan | Web Worker dédié | Lire les fichiers, exécuter le calcul, signaler la progression et permettre l'annulation |
| Interface | React et TypeScript | Synchroniser les vues, afficher les changements et naviguer au clavier |
| Affichage | Liste virtualisée et extraits à la demande | Limiter le rendu aux lignes visibles, y compris pour un XML compact sur une seule ligne |
| Hébergement | GitHub Pages et GitHub Actions | Construire et servir les fichiers statiques de l'application |

**Mémoire.** Conserver les sources et un index compact dans le worker. Transmettre à l'interface les compteurs et les extraits nécessaires à l'affichage. Libérer les données à la fermeture de la comparaison ou lors du remplacement des fichiers. Mesurer le pic de mémoire pendant plusieurs comparaisons successives. Aucun index sur disque prévu.

**Confidentialité.** Fournir tous les composants depuis le site, sans télémétrie de contenu. Ne pas envoyer les XML à un serveur. Bloquer les références externes et afficher les données XML comme du texte. Signaler les constructions non prises en charge. Les profils enregistrés ultérieurement contiendront les réglages seuls.

**Publication.** Tester la version de production sous le chemin `/xmlComparator/`, notamment le chargement du worker et du module WASM après actualisation. Prévoir un contrôle automatisé avant le déploiement. Seuls les fichiers statiques compilés et les exemples synthétiques destinés au site seront publiés. La publication sur GitHub fait l'objet d'une étape distincte.

### Structure de dépôt envisagée

```text
xmlComparator/
├── PLAN.md
├── src/                Interface web et Web Worker
├── wasm/               Comparateur Rust interne à l'application
├── tests/              Scénarios fonctionnels et résultats attendus
├── benchmarks/         Générateur de paires de 10 Mo et mesures
└── .github/workflows/  Tests et déploiement Pages
```

## 6. Feuille de route web

| Étape | Fonctionnalités | Critère de passage |
|---|---|---|
| 0.1 · Première version utilisable | Sélection, dépôt ou collage de deux XML, vue côte à côte, quatre types de changements, clés automatiques ou manuelles, progression, annulation et export JSON | Reproduire le cas du catalogue, afficher les erreurs et ambiguïtés, réussir les tests de 10 Mo de la section 7 et vérifier la version statique sous le chemin Pages. |
| 0.2 · Relecture | Vues unifiée et arborescente, formatage, recherche XPath, profils, clés composées, règles d'exclusion et exports XML et HTML | Conserver la sélection au changement de vue. Rejouer un profil avec le même résultat et retrouver les mêmes opérations dans les trois exports. |
| 0.3 · Dossiers | Comparaison récursive de deux dossiers par chemin relatif | Identifier les fichiers ajoutés, supprimés, modifiés ou illisibles. Traiter les paires successivement et ouvrir leur détail. |
| 0.4 · Fusion et XSD | Appliquer une sélection de changements dans une nouvelle copie, prévisualiser et valider avec un schéma local | Préserver les originaux, bloquer les associations ambiguës et distinguer les erreurs de syntaxe des erreurs XSD. |
| 1.0 · Version web stable | Documentation, exemples, accessibilité et publication des résultats de performance | Rejouer les tests sur les navigateurs de référence et documenter les limites observées. |

## 7. Comment valider la fluidité sur 10 Mo

Générer des paires reproductibles de **10 000 000 octets par fichier** avec des changements connus à l'avance. Utiliser aussi de petits exemples lisibles pour vérifier chaque règle. Les fichiers de charge sont créés à la demande hors du site publié.

| Scénario | Résultat attendu |
|---|---|
| Documents identiques | Aucun changement après analyse complète |
| Catalogue avec identifiants uniques et 1 % des prix modifiés | Retrouver exactement les prix modifiés avec les anciennes et nouvelles valeurs |
| Insertion en tête et déplacement d'un produit modifié | Un ajout, un déplacement et une modification sans déplacement artificiel des autres produits |
| Identifiants dupliqués et groupes sans clé | Signaler les associations incertaines et ne pas inventer de déplacement |
| XML sur une seule ligne et nombreux petits éléments | Naviguer jusqu'au dernier changement sans afficher tout le document à la fois |
| Erreur de syntaxe en fin de fichier | Indiquer la source et la position de l'erreur sans conclure à l'égalité |
| Annulation puis nouvelle comparaison | Ne conserver ni les résultats ni les tâches de la comparaison annulée |

**Objectifs proposés pour la première version, à mesurer.** Sur le catalogue de référence avec 1 % de prix modifiés, viser une médiane de **2 secondes maximum** entre le clic et le premier écran navigable avec les compteurs définitifs. Viser **100 ms maximum** pour passer au changement suivant dans 95 % des navigations et **moins d'une seconde** pour annuler. Rapporter séparément les résultats des cas complexes. Aucun gain de temps ne justifie de masquer une différence.

**Protocole.** Tester la version de production sur Chromium, Firefox et Safari. Documenter la machine, le navigateur, le nombre de nœuds et le profil. Mesurer le premier lancement séparément, puis cinq comparaisons par scénario et cent navigations sur le catalogue. Consigner médiane, étendue, délai de navigation au 95e centile, délai d'annulation et pic mémoire quand il est mesurable. Vérifier l'absence de requêtes contenant les documents et reproduire les tests après plusieurs chargements.

## 8. Premier parcours à réaliser

1. Ouvrir l'exemple du catalogue et afficher le déplacement de A ainsi que le changement de prix.
2. Rejouer le même parcours avec deux fichiers locaux, puis avec la paire de 10 Mo.
3. Vérifier la navigation, l'annulation, les erreurs, les résultats attendus et les temps de réponse dans la version destinée à Pages.
4. Ajuster le calcul ou le rendu selon les mesures avant d'ajouter les vues et les fonctions avancées.

### Références techniques

- [GitHub Pages et hébergement statique](https://docs.github.com/fr/pages/getting-started-with-github-pages/what-is-github-pages)
- [Compilation de Rust vers WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Rust_to_Wasm)
- [Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API)
- [Sélection de dossiers](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/webkitdirectory)
- [Espaces de noms XML, recommandation du W3C](https://www.w3.org/TR/xml-names/)
