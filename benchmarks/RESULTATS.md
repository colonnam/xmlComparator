# Mesure locale du 29 décembre 2026

Sur un Mac Apple M3 Max avec 36 Go de mémoire, Chrome 159.0.8154.113 en mode sans interface et la version de production servie localement, cinq comparaisons successives ont duré 830, 798, 801, 807 et 802 ms entre le clic et l'affichage du résultat, soit une médiane de 802 ms.

La paire est générée par `browser-benchmark.mjs`. Chaque fichier compte 10 000 000 octets et 123 455 éléments produits. Les 1 235 différences attendues ont été vérifiées dans l'export JSON, y compris les identifiants et les valeurs avant et après. Les requêtes observées allaient toutes au serveur local de test.

Cette mesure couvre un catalogue avec des identifiants uniques et des attributs modifiés. Elle ne démontre pas les performances sur d'autres structures, dans Firefox ou Safari, ni les temps de navigation et d'annulation. Le pic mémoire n'a pas été mesuré lors de cet essai. Les résultats sont propres à cette machine et à cette version du prototype.

Après ajout de la vue des sources et de l'association des sous-arbres identiques, le même test donne 833, 804, 797, 801 et 799 ms, soit une médiane de 801 ms. Le temps est mesuré jusqu'à l'affichage du résultat et ne mesure pas séparément le remplissage des panneaux source.

Après ajout de la détection automatique des identifiants, le même test en mode automatique donne 833, 812, 800, 799 et 801 ms, soit une médiane de 801 ms.

Après ajout des profils, des exports et de la vérification UTF-8, le même test donne 829, 803, 799, 799 et 799 ms, soit une médiane de 799 ms.

Après ajout de la vue unifiée, de l'arborescence des différences et des raccourcis, le même test donne 842, 823, 814, 818 et 816 ms, soit une médiane de 818 ms. La mesure porte sur l'arrivée des résultats en vue côte à côte et ne mesure pas l'ouverture d'une grande arborescence.

Après ajout de la comparaison de dossiers et refactorisation de la lecture UTF-8, le scénario individuel donne 836, 802, 799, 799 et 800 ms, soit une médiane de 800 ms. Cette mesure ne porte pas sur la comparaison de dossiers.

Après ajout de l'analyse syntaxique préalable, le scénario individuel donne 822, 805, 800, 801 et 798 ms, soit une médiane de 801 ms.

Après ajout de la recherche XPath et du formatage dans un worker séparé, le scénario individuel donne 842, 799, 798, 796 et 802 ms, soit une médiane de 799 ms. Cette mesure ne porte pas sur le temps ou la mémoire des outils XPath et de formatage.

Après ajout des exclusions, le scénario individuel sans exclusions actives donne 839, 810, 814, 822 et 813 ms, soit une médiane de 814 ms. Le coût des exclusions actives n'a pas encore été mesuré.

Après ajout des exclusions XPath, le scénario individuel sans exclusion active donne 829, 823, 817, 816 et 814 ms, soit une médiane de 817 ms. Un essai exploratoire avec une exclusion XPath active sur un attribut a pris 2 326 ms sur la même paire de 10 Mo et a retrouvé les 1 234 différences restantes attendues. Ce chiffre provient d'une seule exécution et ne donne ni médiane ni mesure mémoire.

Après ajout des clés composées, le scénario individuel en mode automatique sans exclusion active donne 829, 816, 817, 813 et 821 ms, soit une médiane de 817 ms. La performance d'une clé composée sur 10 Mo n'a pas encore été mesurée.

Après ajout de la validation XSD, le scénario individuel de comparaison sans validation ni exclusion active donne 826, 822, 813, 818 et 817 ms, soit une médiane de 818 ms. Ce résultat ne mesure pas le temps ni la mémoire de validation XSD.

Après ajout des positions source nécessaires à la fusion, le scénario individuel de comparaison sans fusion donne 836, 822, 812, 819 et 817 ms, soit une médiane de 819 ms. La prévisualisation de fusion n'a pas été mesurée sur 10 Mo.

Après ajout de la fusion d'éléments, le scénario individuel de comparaison sans fusion donne 822, 812, 813, 817 et 818 ms, soit une médiane de 817 ms. La fusion structurelle elle-même n'a pas été mesurée sur 10 Mo.

Après ajout de la fusion des déplacements, le scénario individuel de comparaison sans fusion donne 828, 825, 813, 817 et 818 ms, soit une médiane de 818 ms. La fusion des déplacements n'a pas été mesurée sur 10 Mo.

Après ajout de la fusion du contenu mixte, le scénario individuel de comparaison sans fusion donne 816, 810, 817, 815 et 816 ms, soit une médiane de 816 ms. La fusion du contenu mixte n'a pas été mesurée sur 10 Mo.

Après prise en charge des commentaires et instructions hors racine, le scénario individuel de comparaison donne 817, 808, 816, 817 et 817 ms, soit une médiane de 817 ms.

Après ajout de la détection entre parents, le scénario courant sans déplacement donne 818, 825, 817, 814 et 815 ms, soit une médiane de 817 ms. Un second scénario de deux fichiers synthétiques de 10 Mo avec 100 000 éléments, un changement de parent et une modification donne 837, 826, 815, 816 et 821 ms, soit une médiane de 821 ms. Les deux opérations attendues ont été vérifiées dans l'export JSON. Ces mesures ne couvrent pas les déplacements ambigus ou multiples.

Après ajout de la fusion entre parents, le scénario de comparaison de deux fichiers de 10 Mo avec un déplacement entre parents et une modification donne 831, 831, 829, 823 et 829 ms, soit une médiane de 829 ms. La prévisualisation de fusion elle-même n'a pas été mesurée sur 10 Mo.

## Mesures supplémentaires sur 10 Mo

Le même Mac M3 Max avec 36 Go et Chrome 159 en mode sans interface a servi aux essais ci-dessous. Les durées incluent l'interaction automatisée avec l'interface et sont arrondies à la milliseconde. Elles ne constituent pas une garantie sur d'autres machines ou documents.

- Fusion d'un déplacement entre deux parents et d'une modification, sur deux fichiers de 10 000 000 octets contenant 100 000 éléments. Trois prévisualisations successives ont pris 1 715, 1 592 et 1 594 ms, soit une médiane de 1 594 ms. Le résultat entier était identique au document cible et les empreintes SHA-256 des fichiers d'origine étaient inchangées. Ce scénario ne mesure ni les sélections nombreuses ni le contenu mixte.
- Validation XSD locale d'un fichier de 10 000 000 octets contenant 100 000 éléments. Trois validations successives ont pris 821, 813 et 801 ms, soit une médiane de 813 ms. Une valeur modifiée volontairement en violation du type attendu a été rejetée. Ce scénario utilise un seul schéma sans import et ne mesure pas tous les schémas.
- Cent navigations dans un résultat de 1 200 différences ont donné une médiane de 33,3 ms et un 95e centile de 35,6 ms. La mesure va du clic à la mise à jour du compteur de sélection. Elle ne mesure pas séparément l'arrivée des lignes dans les panneaux.
- Une annulation demandée immédiatement après le lancement d'une comparaison a rendu la commande de comparaison en 30,6 ms. Aucun ancien résultat n'est réapparu pendant 1,5 seconde. Ce test ne démontre pas l'annulation à chaque étape du calcul.

Les résultats sur Safari restent à mesurer. Une mesure mémoire ultérieure figure ci-dessous. Les trois scripts sont `merge-cross-parent.mjs`, `xsd-ten-megabytes.mjs` et `navigation-cancel.mjs`.


## Firefox et WebKit

Sur le même Mac, en mode sans interface avec Playwright, Firefox 162.0.1 et WebKit 27.2 ont été testés sur la version de production locale. Le moteur WebKit automatisé ne constitue pas un test de l’application Safari elle-même.

Sur la paire de 10 000 000 octets, les cinq temps du clic au résultat sont respectivement de 827, 812, 805, 810 et 806 ms dans Firefox, soit une médiane de 810 ms, et de 827, 813, 820, 834 et 817 ms dans WebKit, soit une médiane de 820 ms. Les 1 235 différences attendues ont été vérifiées dans chaque export JSON. Les requêtes observées visaient le serveur local ou des URL blob locales.

Sur 100 navigations, la médiane et le 95e centile du délai jusqu’à la mise à jour du compteur sont de 33,3 et 34,8 ms dans Firefox, et de 33,4 et 37,4 ms dans WebKit. Une annulation immédiatement après le lancement a pris 31 ms dans chacun des deux moteurs, sans retour d’ancien résultat pendant 1,5 seconde. Ces mesures n’établissent pas les délais des panneaux source ni l’annulation à toutes les étapes.

Quinze parcours automatisés couvrent notamment les dossiers, les exclusions, XPath, les clés composées, la fusion et la validation XSD avec inclusions locales. Les chemins des schémas sont transmis explicitement au worker pour conserver les sous-dossiers avec WebKit. La mémoire dans ces deux moteurs, les autres scénarios de charge et le navigateur Safari restent à vérifier. Pour reproduire ces essais, définir `BROWSER=firefox` ou `BROWSER=webkit` avant la commande du test ou du benchmark, après installation des navigateurs Playwright.


## Mémoire pendant cinq comparaisons

Sur le même Mac M3 Max avec 36 Go, Chromium Playwright 161.0.8219.4 a été démarré sans interface avec un profil temporaire. Une paire de fichiers de 10 000 000 octets, contenant 123 455 produits et 1 235 différences, a été sélectionnée puis comparée cinq fois. Après chaque résultat, le test attend une seconde. Il remplace ensuite les fichiers par le petit exemple et attend trois secondes.

La somme des empreintes des processus Chromium rapportées par l’outil macOS `footprint`, échantillonnée environ toutes les 500 ms, atteint **1 403,5 Mio** au maximum observé. Elle est de 714 Mio avant le chargement des fichiers et de 524,4 Mio au dernier relevé après leur remplacement. Le maximum observé par comparaison est respectivement de 1 108,6, 1 403,5, 1 311,1, 1 305,3 et 999,1 Mio. Les variations illustrent notamment les allocations et libérations du navigateur.

La somme des mémoires résidentes RSS, échantillonnée environ toutes les 100 ms, atteint 2 103 Mio. Cette somme peut compter plusieurs fois des pages partagées. Les deux indicateurs incluent les processus du navigateur et leurs allocations, pas seulement celles du comparateur. Les échantillons peuvent manquer un pic plus bref et ne constituent pas une mesure de mémoire physique unique ni une preuve d’absence de fuite. Le relevé après remplacement montre une baisse dans cet essai, sans garantir le comportement sur une session plus longue ou d’autres XML. Aucun objectif chiffré de mémoire n’est fixé dans le plan.

Pour reproduire, servir la version compilée localement puis lancer `npm run benchmark:memory`. Le script utilise `ps` sur macOS ou Linux et relève en plus `footprint` sur macOS. Chromium Playwright doit être installé, ou son exécutable fourni avec `CHROME_PATH`.


## Scénarios de charge complémentaires

Sur le même Mac M3 Max avec 36 Go, cinq comparaisons par scénario ont été exécutées sur une paire de 10 000 000 octets par fichier et 100 000 éléments, en mode sans interface. La paire comporte du remplissage d’espaces pour atteindre exactement la taille cible. Les temps ci-dessous vont du clic à la réponse du nouveau worker et à l’apparition du résultat ou de l’erreur. Le premier chiffre est le premier essai du scénario, suivi de la médiane et de l’étendue des cinq essais, en millisecondes. Le premier essai de chaque scénario n’est pas nécessairement un démarrage à froid du navigateur.

| Scénario | Chromium 161.0.8219.4 | Firefox 162.0.1 | WebKit 27.2 |
|---|---:|---:|---:|
| Documents identiques | 345 / 333 / 331–345 | 385 / 350 / 340–385 | 285 / 266 / 265–285 |
| Ajout, déplacement et modification | 549 / 566 / 549–583 | 585 / 585 / 559–599 | 483 / 466 / 466–483 |
| Identifiants dupliqués et éléments sans clé | 380 / 382 / 366–383 | 390 / 391 / 383–392 | 296 / 299 / 296–301 |
| Ligne unique, 1 000 modifications | 596 / 596 / 566–600 | 591 / 591 / 574–617 | 497 / 497 / 482–499 |
| Erreur de syntaxe en fin de fichier | 293 / 298 / 293–316 | 306 / 306 / 298–307 | 248 / 248 / 248–249 |

L’export a confirmé zéro changement pour les documents identiques, exactement un ajout, un déplacement et une modification pour le deuxième scénario, puis deux associations incertaines sans déplacement inventé pour le troisième. Le scénario sur une ligne a retrouvé les 1 000 identifiants et valeurs attendus, permis de naviguer jusqu’au dernier et limité l’extrait source affiché. L’erreur indique le nouveau fichier et l’octet 9 999 996, sans présenter de résultat.

Dans chaque moteur, une autre comparaison a été annulée immédiatement puis relancée. Aucun résultat de la tâche annulée n’est revenu durant 1,5 seconde, et la nouvelle comparaison a retrouvé les 1 000 différences. Ces essais n’établissent pas l’annulation à toutes les étapes ni la justesse de tous les XML. WebKit automatisé ne remplace pas Safari. Les performances dépendent du matériel et de la structure. Le script reproductible est `npm run benchmark:scenarios`.


## Extraits centrés sur une ligne de 10 Mo

Après ajout des extraits centrés sur la différence, le scénario sur une ligne a été rejoué sur le même Mac avec 100 000 éléments et 1 000 modifications. Les cinq comparaisons ont donné respectivement 620, 596, 599, 599 et 599 ms dans Chromium 161, 759, 720, 732, 723 et 692 ms dans Firefox 162, et 546, 531, 532, 516 et 517 ms dans WebKit 27.2. Le dernier élément modifié était visible dans les deux extraits, qui restent limités à environ 500 caractères.

Pour 100 navigations successives, la mesure va du clic sur « différence suivante » à l’affichage du bon extrait dans les deux panneaux. Médiane et 95e centile sont respectivement de 66,7 et 67,5 ms dans Chromium, 33,1 et 34,8 ms dans Firefox, et 33,4 et 41 ms dans WebKit. Cette mesure est propre à ce document et cette machine. Un test complémentaire vérifie les changements de sélection sur une longue ligne contenant des accents et des caractères hors du plan multilingue de base. La mesure se rejoue avec `CASE=ligne npm run benchmark:scenarios`.

Après ajout des messages de progression, le scénario sur une ligne a été rejoué dans Chromium 161 sur la même machine. Cinq comparaisons ont pris 641, 598, 616, 616 et 633 ms. Sur 100 navigations, la médiane et le 95e centile jusqu’à l’affichage des deux extraits sont de 66,6 et 67,5 ms.


## Groupes importants de candidats ambigus

Sur le même Mac M3 Max avec 36 Go, deux fichiers de 10 000 000 octets ont été générés avec 100 000 éléments candidats par version, complétés par des espaces. Les cinq mesures vont du clic à la réponse du worker et à l’affichage du résultat, sans inclure le téléchargement du rapport. Dans le groupe de frères, elles sont de 578, 564, 563, 575 et 567 ms sur Chromium 161, de 807, 780, 798, 798 et 791 ms sur Firefox 162, et de 592, 568, 572, 556 et 576 ms sur WebKit 27.2.

Pour une ambiguïté entre parents avec le même nombre de candidats, elles sont de 912, 887, 890, 892 et 880 ms sur Chromium, de 1 167, 1 137, 1 146, 1 138 et 1 125 ms sur Firefox, et de 834, 819, 818, 825 et 847 ms sur WebKit. Un seul groupe incertain est présenté, sans déplacement inventé. Chaque liste affiche 25 candidats à la fois et permet d’atteindre directement la dernière page. Les 100 000 candidats de chaque côté ont été vérifiés dans l’export JSON, qui représente environ 31 Mo dans cet essai. La mémoire et le temps de téléchargement de l’export n’ont pas été mesurés. Les chiffres dépendent de la machine et ne remplacent pas un test de Safari.

Le scénario est reproductible avec `npm run benchmark:candidates`, et avec `CROSS_PARENT=1 npm run benchmark:candidates` pour le cas entre parents. Après ajout du surlignage des balises, le scénario des 1 000 modifications sur une ligne a donné 630, 613, 599, 600 et 616 ms sur Chromium, avec un 95e centile de 67,2 ms sur 100 navigations jusqu’aux deux extraits.


## DOCTYPE et entités textuelles

Sur le même Mac M3 Max, deux fichiers de 10 000 000 octets contenant un DOCTYPE et 100 000 éléments avec une entité interne textuelle ont été comparés cinq fois dans Chromium 161. Les durées du clic au résultat sont de 587, 564, 550, 566 et 566 ms. Les 1 000 modifications attendues ont été vérifiées dans l’export JSON. Le scénario contient du remplissage d’espaces et ne mesure pas tous les types de DTD. Il se reproduit avec `npm run benchmark:doctype`.
