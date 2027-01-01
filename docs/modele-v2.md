# Modèle de fiche Anthèse V2 : cahier des charges pour Foundry (CSB)

La V2 a d'abord été construite dans l'app. Ce document décrit les champs à créer dans Custom System Builder
pour que les fiches Foundry V2 et celles de l'app soient compatibles.

**Règle d'or : chaque champ CSB doit avoir exactement la clé (`key`) indiquée ici.**

Le plus simple est de **dupliquer le modèle V1** (`B8jGWX7IoHFaw5fD`) : la plupart des clés existent déjà.
Il reste alors à retirer, renommer et ajouter ce qui est listé ci-dessous.

Une fois le modèle prêt, exporte un personnage V2 bien rempli et dépose-le dans `fiches/`. L'app pourra alors :
- reconnaître le modèle (son identifiant ira dans `templateIds` de `app/systems/anthese-v2.js`) ;
- exporter les fiches V2 vers Foundry.

## Ce qui ne change pas (clés de la V1, à garder telles quelles)

| Partie | Clés |
|---|---|
| 13 compétences (0 à 6) | `Physique`, `Symbiose`, `Volonte`, `Deplacement`, `Persuasion`, `Observation`, `Affrontement`, `Duperie`, `Savoir`, `Finesse`, `Art`, `Ressources`, `Chance` |
| Endurance (5 cases) | `Stamina1`, `Stamina1_copy1`, `Stamina1_copy1_copy1`, `Stamina1_copy1_copy1_copy1`, `Stamina1_copy1_copy1_copy1_copy1` |
| Plaies | `WoundsText1`, `WoundsText1_copy1`, `WoundsText1_copy1_copy1`, `WoundsText1_copy1_copy1_copy1` |
| Niveau de Symbiose (0 à 18) | `SymbioseLevel` |
| 6 Symbioses : nom et rang (0 à 3) | `SymbiosisName1` et ses suffixes `_copy5`, `_copy4`, `_copy3`, `_copy1`, `_copy2` ; rangs `Symbiosis1` à `Symbiosis6` |
| Textes | `ApperanceText`, `BackstoryText`, `CampaignNotes` |
| Inventaire | `Inventory` |

Les formules ne changent pas non plus :
- **Endurance** : 3 cases, +1 si Physique est > 1, +1 si elle est > 3.

## À retirer

- Les 5 cases d'Assistance (`Stamina1_copy2` et suivantes). Le passif de Symbiose devient : à 2, lancer une action d'Assistance jusqu'à 2 fois par scène d'action ; à 4, jusqu'à 3 fois. Le passif de Volonté ne récupère plus que de l'Endurance.
- `TeachingSkillChoice` et `TeachedSkillExpUp` : l'Apprentissage n'existe plus.
- `Branch1` à `Branch7` : la liste des Branches choisies.
- `branches_perso` : la table des Branches (Outilleur, Décuplé…). Elle n'apparaît plus que comme « Exemples de Ramure » dans l'assistant de création de l'app.
- `SymbiosisPower1…` (et ses suffixes) : le pouvoir de Symbiose du rang 3 n'existe plus, remplacé par le concept (voir plus bas).
- `PowerFifth1…` et `PowerSixth1…` : les 5e et 6e pouvoirs de chaque Arbre. Une Branche d'Anthèse en a 4.

## À renommer

| V1 | V2 | Détail |
|---|---|---|
| Niveau de Branche `BrancheLevel` (0 à 7) | **Nœud `NoeudLevel` (0 à 6)** | nouvelle clé |
| Arbres d'Anthèse | **Branches d'Anthèse** | les clés restent celles de la V1 (tableau suivant), seul l'affichage change |

## Branches d'Anthèse (3)

| | Branche 1 | Branche 2 | Branche 3 |
|---|---|---|---|
| Nom (concept, en majuscules) | `PowerTitleMinor1` | `PowerTitleMinor1_copy1` | `PowerTitleMinor1_copy1_copy1` |
| Compétence liée (clé d'une compétence) | `PowerSkill1` | `PowerSkill2` | `PowerSkill3` |
| Utilisations restantes (max = valeur de la compétence liée) | `PowerUsesNumber1` | `PowerUsesNumber1_copy1` | `PowerUsesNumber1_copy1_copy1` |
| Pouvoir 1 | `PowerFirst1` | `PowerFirst1_copy1` | `PowerFirst1_copy1_copy1` |
| Pouvoir 2 | `PowerSecond1` | `PowerSecond1_copy1` | `PowerSecond1_copy1_copy1` |
| Pouvoir 3 | `PowerThird1` | `PowerThird1_copy1` | `PowerThird1_copy1_copy1` |
| Pouvoir 4 | `PowerFourth1` | `PowerFourth1_copy1` | `PowerFourth1_copy1_copy1` |
| **Biologie** (nouveau, texte riche) | `Biologie1` | `Biologie2` | `Biologie3` |
| **A évolué** (nouveau, case à cocher) | `Evolution1` | `Evolution2` | `Evolution3` |
| **Seconde Biologie** (nouveau, texte riche) | `BiologieEvo1` | `BiologieEvo2` | `BiologieEvo3` |

### Visibilité des pouvoirs : seuils décalés

| Valeur de la compétence liée nécessaire | Pouvoir 1 | Pouvoir 2 | Pouvoir 3 | Pouvoir 4 |
|---|---|---|---|---|
| Branche 1 | 1 | 2 | 3 | 4 |
| Branche 2 | 2 | 3 | 4 | 5 |
| Branche 3 | 3 | 4 | 5 | 6 |

En formule de visibilité CSB, sur le modèle de la V1 : le pouvoir *k* de la Branche *b* est visible si
`ref(PowerSkill<b>) > b + k − 2`. Par exemple :
- pouvoir 1 de la Branche 2 : `ref(PowerSkill2) > 1` ;
- pouvoir 4 de la Branche 3 : `ref(PowerSkill3) > 5`.

La V1 avait déjà en partie ces seuils décalés (Arbres 2 et 3), sans que ce soit voulu. En V2, c'est la règle.

**Seconde Biologie** : visible seulement si la case `Evolution<b>` est cochée.

Dans l'app, ces textes ont leur propre onglet, « Organe d'Anthèse », séparé des pouvoirs : la Biologie y est l'« organe initial », la seconde Biologie l'organe « après évolution ». Les clés ne changent pas.

## Symbioses (nouveau)

Entrer en Symbiose avec un autre personnage, c'est **se lier à l'une de ses Branches d'Anthèse**.
Pour chaque Symbiose <n> (1 à 6, dans l'ordre des noms ci-dessus) :

| Champ | Clé | Type |
|---|---|---|
| Branche liée (nom, en majuscules) | `SymbiosisBranch<n>` | texte |
| Compétence liée à cette Branche | `SymbiosisSkill<n>` | liste des 13 compétences (même liste que `PowerSkill1`) |
| Branche d'Anthèse du personnage fusionnée (rang 3, son nom) | `SymbiosisOwnBranch<n>` | texte (ou liste des noms `PowerTitleMinor1…`) |
| Concept fusionné (rang 3) : une Branche du personnage + la Branche du symbiote vers laquelle il tend | `SymbiosisConcept<n>` | texte riche (remplace `SymbiosisPower…`) |

- **Rang 1** : +1 dans la compétence `SymbiosisSkill<n>`. L'app l'ajoute directement à la valeur de la compétence à la création : **pas de formule à créer dans Foundry**.
- **Rangs 2 et 3** : rien de particulier.
- **Rang 3** : la Branche fusionnée et le concept fusionné deviennent visibles (formule de visibilité : `ref(Symbiosis<n>) > 2`, comme l'ancien pouvoir).

## Règles de création (appliquées par l'app)

- **Symbioses d'abord** (juste après l'identité) : 2 au rang 1 au départ, chacune liée à une Branche d'un autre personnage → **+1 dans la compétence liée à cette Branche**. Autant de points que le niveau de Symbiose, répartis librement (rang 3 au maximum, 6 Symbioses au maximum).
- **Nœud 1** : 1 compétence à 2 et **2 compétences à 1** (plus les points des Symbioses : un débutant a 2, 1, 1 et deux +1). Le joueur crée la Branche d'Anthèse 1 : nom (concept), compétence liée, pouvoirs débloqués et Biologie.
- **Nœuds 2 et 3** : +1 dans **3** compétences différentes, puis une nouvelle Branche d'Anthèse, avec sa Biologie.
- **Nœuds 4 à 6** : +1 dans **3** compétences différentes. Une Branche d'Anthèse **qui n'a pas encore évolué** évolue : elle gagne sa seconde Biologie. Au Nœud 6, les trois ont évolué.
- **À chaque Nœud** : si la compétence liée d'une Branche monte, celle-ci peut débloquer un pouvoir à décrire.
- **Compétences** : 6 au maximum, points des Symbioses compris.
- **Pouvoirs et Biologies** : une phrase ou un concept simple, sans règle chiffrée. Le MJ fixe la difficulté du jet.
