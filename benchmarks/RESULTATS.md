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

## Vérification après corrections P0

Sur la même machine (Mac M3 Max, 36 Go, Chromium 161.0.8219.4), le catalogue de référence contient 123 455 éléments par document, chaque fichier fait 10 000 000 octets, et les 1 235 différences attendues ont été vérifiées dans l’export JSON. Les durées de cinq passages sont 834, 812, 815, 816 et 818 ms, soit une médiane de 816 ms. Cette mesure attend l’apparition du titre et des extraits de la première différence.

## Vérification finale du plan de correction

Mesures refaites sur le Mac M3 Max avec 36 Go, Chromium 161.0.8219.4, Playwright sans interface et le build de production local. Le catalogue contient 123 455 éléments par document et 1 235 changements vérifiés dans les exports. Cinq durées du clic jusqu’au résultat et aux extraits: 1 349, 1 325, 1 338, 1 328 et 1 330 ms; médiane 1 330 ms. Les requêtes observées visaient uniquement `127.0.0.1` et les workers WebAssembly locaux.

Le benchmark sans clé fabrique, pour chaque passage, deux fichiers de 10 000 000 octets, vérifie une seule modification `/r/@v` de 1 à 2 et les deux extraits. Cinq durées (ms), médiane et étendue:

| Enfants | Mode | Durées | Médiane | Min–max |
|---:|---|---|---:|---:|
| 10 000 | Sans clé | 330.3, 338.4, 334.7, 843.6, 333.4 | 334.7 | 330.3–843.6 |
| 20 000 | Sans clé | 844.1, 854.2, 850.0, 847.1, 848.6 | 848.6 | 844.1–854.2 |
| 40 000 | Sans clé | 851.0, 846.8, 846.9, 846.4, 838.5 | 846.8 | 838.5–851.0 |
| 80 000 | Sans clé | 847.4, 842.4, 842.9, 844.2, 839.3 | 842.9 | 839.3–847.4 |
| 40 000 | Clés uniques | 846.2, 852.4, 850.1, 838.8, 851.5 | 850.1 | 838.8–852.4 |

La série 10 000 enfants contient un passage atypique de 843.6 ms; la médiane et l’étendue le montrent. Le seuil supplémentaire de 2 s à 80 000 enfants est respecté sur cette machine.

Cent navigations sur 1 200 différences ont donné 66.6 ms de médiane et 68.7 ms au 95e centile jusqu’aux deux extraits; le maximum est 70.4 ms. L’annulation immédiate a rendu la commande en 27.2 ms et aucun résultat tardif n’est réapparu. Les scénarios de charge de 10 Mo ont aussi validé documents identiques, ajout/déplacement/modification, ambiguïtés, ligne unique avec 1 000 différences (P95 navigation 69 ms), erreur XML proche de la fin et annulation suivie d’une nouvelle comparaison.

Les mesures spécialisées refaites sont: DOCTYPE, 1 000 changements, 644/630/633/633/633 ms; XPath avec 1 234 différences, un essai à 2 824 ms; fusion d’un déplacement entre parents et d’une modification, 1 668/1 573/1 564 ms, copie identique à la cible et empreintes des originaux inchangées; validation XSD locale, 818/815/818 ms, mutation invalide rejetée; 100 000 candidats par côté, 608/603/591/606/602 ms, rapport JSON de 37 860 085 octets; déplacement entre parents et modification, 819/806/816/818/815 ms. Ces cas ont des jeux de données différents et leurs temps ne se comparent pas directement au catalogue.

Une mesure distincte de clé composée `code + shop` utilise deux XML de 10 000 000 octets, 40 000 éléments et une modification de prix. Les cinq passages ont pris 840.9, 842.5, 846.3, 842.0 et 834.5 ms, médiane 842.0 ms. Le chemin avec les deux attributs et les valeurs avant/après ont été vérifiés.

Le benchmark mémoire final comprend cinq comparaisons, l’arborescence, les exports JSON/XML/HTML, puis le remplacement des sources. Sur l’ensemble des processus Chromium, le pic observé est de 2 100.2 Mio de RSS cumulé pendant la comparaison et de 1 408.5 Mio d’empreinte `footprint`. L’arborescence a atteint 1 586.2 Mio RSS; la phase des trois exports, 1 608.1 Mio. Après remplacement, les dernières valeurs relevées étaient 1 377.5 Mio RSS et 572.8 Mio `footprint`. Ces mesures incluent l’ensemble des processus du navigateur, les allocations partagées peuvent être comptées plusieurs fois en RSS, et l’échantillonnage peut manquer des pics brefs. Il ne s’agit pas de la mémoire seule du comparateur.

Les 30 scripts `test:*` ont passé sur Chromium, Firefox et WebKit. R a passé 55 tests avec 1 mesure ignorée; W, V et le build ont réussi. L’annulation synchronisée a été mesurée séparément sur Firefox (31.3/28.6/27.6 ms en lecture/comparaison/extraits) et WebKit (32.1/34.0/25.4 ms); aucun résultat tardif n’est revenu. Sur Chromium, les temps étaient 26.8/39.8/24.4 ms. L’échec temporaire d’un nom de test invalide a rendu le code 1, et le serveur lancé sur le port 4174 a été fermé. Safari réel, VoiceOver et une seconde machine moins puissante n’étaient pas disponibles et restent à vérifier.

Le scénario sur une ligne, avec 100 000 éléments et 1 000 modifications, a pris 608, 616, 616, 616 et 616 ms. Sur 100 navigations, la médiane est de 66,7 ms et le 95e centile de 68 ms jusqu’à la mise à jour des extraits. Dans le scénario distinct à 1 200 modifications, le 95e centile est de 68,4 ms. L’annulation immédiate a pris 26,5 ms et aucun résultat tardif n’est réapparu.

Les mesures incluent les interactions Playwright et sont spécifiques à ce Mac et à ces documents. Elles ne couvrent pas Safari, une seconde machine ni tous les profils. Le relevé mémoire comprend l’ensemble des processus Chromium, avec un maximum de 1 505 Mio mesurés par `footprint` et de 2 090,6 Mio en somme RSS. Après remplacement des fichiers, le dernier relevé `footprint` est 510,5 Mio. Ces sommes ne représentent pas uniquement la mémoire de l’application.

## Après la revue locale de 607c7cf et des corrections en cours

Mac Apple M3 Max, 36 Go, Chromium 161.0.8219.4 sans interface, version de production servie localement. Chaque fichier mesure 10 000 000 octets. Pour chaque série, le premier passage est séparé des cinq suivants. Durées en millisecondes jusqu’au résultat et aux deux extraits.

| Scénario | Premier passage | Cinq mesures | Médiane | Min – max |
|---|---:|---|---:|---|
| Catalogue automatique, 123 455 produits | 1 347 | 1 327 / 1 335 / 1 330 / 1 321 / 1 334 | 1 330 | 1 321 – 1 335 |
| 10 000 enfants sans clé | 346,8 | 335,1 / 329,4 / 328,6 / 341,1 / 356 | 335,1 | 328,6 – 356 |
| 20 000 enfants sans clé | 847,3 | 844,2 / 850 / 333,7 / 855,9 / 339,2 | 844,2 | 333,7 – 855,9 |
| 40 000 enfants sans clé | 845,8 | 844,8 / 859,6 / 834,5 / 853,1 / 851,3 | 851,3 | 834,5 – 859,6 |
| 80 000 enfants sans clé | 851,6 | 843 / 846,7 / 850,8 / 840,1 / 851,5 | 846,7 | 840,1 – 851,5 |
| 40 000 enfants avec clé | 846,2 | 847,4 / 834,2 / 858,3 / 838,8 / 840,8 | 840,8 | 834,2 – 858,3 |

Le catalogue donne les 1 235 modifications de prix attendues dans le JSON. Pour les cinq autres séries, chaque passage contrôle une seule modification, son chemin `/r/@v`, les valeurs `1` et `2` et les extraits. La dispersion à 20 000 enfants ne permet pas de déduire une progression régulière des temps.

Sur le catalogue distinct de 120 000 éléments et 1 200 écarts, 100 navigations donnent une médiane de 66,7 ms, un 95ᵉ centile de 67,5 ms et un maximum de 68,1 ms. L’annulation prend 31,6 ms sans résultat tardif. Les seuils de 2 s et 100 ms sont respectés dans cet environnement. Les mesures sur une seconde machine restent à faire.

## Après la deuxième revue locale

Sur le même Mac M3 Max de 36 Go, `npm run benchmark:browser` a été rejoué sur le site compilé, seul dans Chromium sans interface, après la fin des tests. Chaque catalogue comporte 123 455 produits et mesure 10 000 000 octets. Le premier passage prend 1 354 ms. Les cinq suivants prennent 1 329, 1 338, 1 328, 1 318 et 1 335 ms, soit une **médiane de 1 329 ms** et une étendue de 1 318 à 1 338 ms. Le rapport JSON contient exactement les 1 235 changements de prix attendus. Les requêtes observées sont locales.

Seul le catalogue a été remesuré pour cette revue. Les autres chiffres ci-dessus proviennent des campagnes précédentes.

## Après la troisième revue locale

Sur le Mac M3 Max de 36 Go, les deux mesures ont été exécutées successivement sur la version compilée dans Chromium 161.0.8219.4. Chaque XML mesure 10 000 000 octets.

| Mesure | Premier passage séparé (ms) | Cinq essais (ms) | Médiane (ms) |
|---|---:|---|---:|
| `benchmark:browser` · 123 455 produits | 1 344 | 1 330 / 1 332 / 1 334 / 1 334 / 1 336 | 1 334 |
| `benchmark:doctype` · 100 000 éléments avec entité interne | Aucun | 688 / 648 / 649 / 649 / 666 | 649 |

Pour le catalogue, le chronomètre attend le résultat et les deux extraits surlignés. Les 1 235 changements de prix ont été vérifiés dans le JSON. Les requêtes observées sont locales. Pour le DOCTYPE, la mesure s’arrête à l’affichage du résumé des 1 000 changements. Les données et les points d’arrêt diffèrent, ces temps ne permettent donc pas d’isoler le coût du DOCTYPE. Les autres mesures restent celles des campagnes précédentes.

## Après la quatrième revue locale

Sur le Mac M3 Max de 36 Go, Chromium 161.0.8219.4 a exécuté les deux mesures successivement sur la version compilée, après les tests. Les fichiers font 10 000 000 octets chacun.

| Mesure | Premier passage séparé (ms) | Cinq essais (ms) | Médiane (ms) |
|---|---:|---|---:|
| `benchmark:browser` · 123 455 produits | 1 381 | 1 314 / 1 319 / 1 320 / 1 334 / 1 329 | 1 320 |
| `benchmark:doctype` · 100 000 éléments avec entité interne | Aucun | 655 / 629 / 633 / 633 / 633 | 633 |

Le catalogue attend le résultat et les deux extraits surlignés. Les 1 235 changements de prix ont été vérifiés dans le JSON. Les requêtes observées sont locales. Le cas DOCTYPE attend le résumé des 1 000 changements. Les séries utilisent des documents et des points d’arrêt différents. Les chiffres des autres scénarios proviennent des campagnes précédentes.

## Après la cinquième revue locale

Sur le même Mac M3 Max de 36 Go, les mesures Chromium 161.0.8219.4 utilisent deux fichiers de 10 000 000 octets chacun. Les mesures finales ont été effectuées après les tests.

### Fusion d’un déplacement

`npm run benchmark:merge-whitespace` échange les deux premiers des 30 000 éléments. Chaque variante comporte les mêmes identifiants et attributs, avec des espaces en fin de contenu pour atteindre exactement 10 Mo. Les trois essais de chaque variante sont alternés. Le chronomètre inclut le démarrage du worker de fusion et la réception de la copie. Il exclut la comparaison initiale et l’affichage. La copie a été vérifiée caractère par caractère à chaque essai.

| XML | Avant (ms) | Médiane avant | Après (ms) | Médiane après |
|---|---|---:|---|---:|
| Compact | 663 / 656 / 658 | 658 ms | 706 / 699 / 701 | 701 ms |
| Un saut de ligne entre éléments | 2 040 / 2 052 / 2 045 | 2 045 ms | 748 / 771 / 751 | 751 ms |

Le temps médian avec sauts de ligne baisse de 63 %. Le cas compact augmente de 43 ms. Trois essais sur une machine ne suffisent pas à généraliser ces variations.

### Comparaisons

| Mesure | Premier passage séparé (ms) | Cinq essais (ms) | Médiane (ms) |
|---|---:|---|---:|
| `benchmark:browser` · 123 455 produits | 1 350 | 1 323 / 1 317 / 1 318 / 1 332 / 1 318 | 1 318 |
| `benchmark:doctype` · 100 000 éléments avec entité interne | Aucun | 686 / 698 / 683 / 666 / 666 | 683 |

La première série attend le résultat et les deux extraits surlignés. Les 1 235 changements de prix ont été vérifiés dans le JSON. Les requêtes observées sont locales. Le cas DOCTYPE attend le résumé des 1 000 changements. Les autres mesures restent celles des campagnes précédentes.

## Après la sixième revue locale

Mac M3 Max, 36 Go, Chromium 161.0.8219.4. Compilation locale basée sur `607c7cf`, corrections incluses. Deux fichiers de 10 000 000 octets chacun. Mesures en série après les tests fonctionnels, avec les mêmes protocoles que pour la cinquième revue.

| Scénario | Premier passage séparé en ms | Essais chronométrés en ms | Médiane en ms |
|---|---:|---|---:|
| Catalogue de 123 455 produits, résultat et deux extraits navigables | 1 355 | 1 327 / 1 336 / 1 330 / 1 340 / 1 326 | 1 330 |
| DOCTYPE et entité interne, résumé de 100 000 éléments | Aucun | 664 / 649 / 649 / 649 / 668 | 649 |
| Fusion seule de 30 000 éléments compacts | Aucun | 704 / 695 / 686 | 695 |
| Fusion seule avec un saut de ligne entre éléments | Aucun | 736 / 740 / 760 | 740 |

Les 1 235 modifications du catalogue figurent dans le JSON. Le résumé avec DOCTYPE compte 1 000 modifications. Les six copies fusionnées sont identiques à leur cible. Ces mesures concernent cette machine et ces jeux de données. Les commandes sont `npm run benchmark:browser`, `npm run benchmark:doctype` et `npm run benchmark:merge-whitespace`.
