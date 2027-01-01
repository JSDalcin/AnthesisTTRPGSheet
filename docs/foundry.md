# Intégration Foundry ⇄ FicheRPG

Cible actuelle : Foundry v14 (14.369), Custom System Builder 6.1.2, hébergement Molten.

## Principe

Une seule source : la configuration `app/systems/anthese-v2.js`. Elle sert à l'app, au modèle CSB (généré) et au module Foundry
(qui embarque une copie complète de l'app). Une règle modifiée là change donc partout.

| Élément | Rôle |
|---|---|
| `tools/make-v2-template.mjs` | génère le modèle CSB V2 depuis la mise en page V1 et la configuration V2 |
| `app/foundry.js` | partagé : champs échangés, nettoyage, différences, fusion, conversion V1 → V2, protocole |
| `app/link.js`, `app/store.js` | côté app : lien en direct ; stockage en mémoire quand l'app est affichée dans Foundry |
| `foundry/anthese-link/` | module : `actors.js` données, `bridge.js` dialogue, `requests.js` personnages proposés au MJ, `panel.js` app intégrée, `main.js` interface |
| `foundry/macros/` | macros du monde adaptées à la V2, à coller à la main |
| `tools/build-module.mjs` | assemble le module ; la CI le publie avec l'app (`/foundry/module.json`, `/foundry/anthese-link.zip`) |

## Installer (MJ)

1. Faire une sauvegarde du monde (snapshot).
2. Foundry, écran de configuration → Modules → Installer → coller l'URL de manifeste :
   `https://jsdalcin.github.io/AnthesisTTRPGSheet/foundry/module.json`
3. Dans le monde : activer « Anthèse : lien avec FicheRPG ».
4. Onglet Acteurs → bouton **Anthèse** → installer les modèles (**personnage V2** et **nef**), puis **Passer en V2** pour choisir les personnages.
5. Coller `foundry/macros/imprime-fiche.js` dans la macro « Imprime-Fiche ». « AjouterBranche » ne sert plus en V2.

Sans le module : le modèle seul (`foundry/anthese-link/templates/anthese-v2.json`) s'importe par le bouton d'import de modèles de CSB.

## Utiliser

**Ordinateur** : bouton Anthèse → **Ouvrir FicheRPG**, ou clic droit sur un personnage (ou menu ⋮ de sa fiche) :
- **Ouvrir dans FicheRPG** : l'app dans une fenêtre de Foundry. Les jets vont dans le chat comme de vrais jets 4dF.
- **Synchroniser avec l'app hors ligne** : ouvre l'app de GitHub Pages et fusionne ce personnage avec son coffre.
- **Monter de niveau (guidé)** et **Monter en Symbiose (guidé)** : les guides de l'app. Aussi en boutons sur la fiche de Foundry, sous les deux jauges.
- **Exporter vers FicheRPG** : fichier à importer dans l'app.
- **Passer en V2** / **Revenir à la fiche V1** (MJ).

Dans le bouton Anthèse : **Vue de groupe et Symbioses** (un joueur n'y voit que ses propres personnages, plus la carte partagée par le MJ) et **Synchroniser mon coffre**.
Clic droit sur un acteur → **Carte de ses Symbioses** : la même carte, centrée sur ce personnage.

**Téléphone** : ouvrir l'adresse du serveur et se connecter avec son compte. Les fiches prennent tout l'écran, la carte n'est pas chargée.
« Voir Foundry » montre l'interface habituelle (sans carte), « Mes fiches » revient. Réglage par appareil : « Affichage téléphone ».

Dans Foundry, le coffre = les personnages Anthèse dont le joueur est propriétaire (tous pour le MJ, archives exclues). Rien n'est enregistré
dans le navigateur, sauf les réglages de l'appareil. Créer un personnage depuis l'app demande le droit de créer des acteurs.
L'historique des jets de l'app s'efface à la fermeture : il reste dans le chat.

**Mises à jour** : le MJ est averti à l'ouverture du monde. Module : écran de configuration → Modules → Mettre à jour. Modèle : bouton Anthèse.

## Carte des Symbioses partagée

Vue de groupe → Symbioses → **Partager avec les joueurs** (MJ) : portraits, rangs, Branches liées et personnages montrés. Au premier partage,
les personnages appartenant à un joueur sont cochés. Le client du MJ écrit un **extrait** dans le réglage de monde `mapData`, lisible par tous :
noms, couleurs, miniatures et liens des personnages cochés, rien d'autre (`X.sharedMap`, `scripts/share.js`). Il se met à jour tant qu'un MJ est
connecté. Un joueur voit en plus les noms écrits sur ses propres fiches. Hors de Foundry : « Envoyer l'image » (les joueurs reçoivent une image fixe).

## Combat

Onglet Combat → **État des personnages** (ou bouton Anthèse) : Endurance et Plaies des participants, dans l'ordre des tours, avec le tour en cours et les
« hors combat ». C'est le combat affiché dans l'onglet. Un jeton non lié est envoyé sous l'identité du jeton : ses cases modifient le jeton, pas la fiche du
monde. Un joueur n'y voit que ses personnages. Les participants sans fiche Anthèse sont nommés au MJ, sans état.

**Groupe temporaire** (vue de groupe → Temporaire) : y glisser des personnages, aussi depuis l'onglet Acteurs, ou y copier le combat. Il est gardé
sur l'appareil jusqu'à « Vider le groupe ».

## Nef

Modèle CSB `AntheseNefModel1`, généré depuis `app/systems/nef-v1.js` par `node tools/make-nef-template.mjs`. Voilures, pouvoirs du navigateur et arsenal
sont des tableaux dynamiques de CSB : `propsFromActor`/`propsToActor` les convertissent en listes pour l'app, et le module remplace la liste
entière (sinon une ligne retirée reviendrait). Totaux : `sum(lookup('Voilures', 'slots'))` ; `sum(0, lookup(…))` donne ERROR.

## Synchroniser mon coffre

Bouton dans le coffre de l'app affichée dans Foundry (ordinateur et téléphone) et dans le menu Anthèse. Il ouvre l'app hors ligne, **dans le même
navigateur**, qui montre ce qu'il y a à faire ; rien ne change avant la validation (`F.syncPlan`) :
- seulement dans Foundry → ajoutée à l'app (décoché par défaut pour le MJ, qui reçoit tous les personnages) ;
- changée d'un côté, ou des deux sans conflit → mise à jour ;
- mêmes champs changés des deux côtés, ou versions différentes jamais liées → choisir Foundry, l'app ou plus tard ;
- V1 dans l'app et V2 dans Foundry → la V2 est ajoutée, la V1 gardée dans le dossier « Anciennes fiches » ;
- seulement dans l'app → créée dans Foundry, ou **proposée au MJ** si le joueur n'a pas le droit de créer. La demande est rangée sur
  l'utilisateur du joueur (flags) : elle attend le MJ s'il est absent (« Personnages proposés » dans le menu Anthèse).

Aucune fiche n'est supprimée, d'un côté ou de l'autre. Ensuite, les fiches se suivent en direct tant que les deux fenêtres sont ouvertes.

## Règles de synchronisation

- Foundry décide quels personnages sont envoyés ; l'app ne renvoie que des changements de ceux-là.
- Seuls les champs connus sont écrits dans Foundry, au bon type, sans balise dangereuse ni formule CSB.
- Changements des deux côtés hors lien : fusionnés champ par champ ; en cas de conflit sur un même champ, l'app l'emporte
  (sauf « Synchroniser mon coffre », qui demande).
- L'app hors ligne demande l'accord du joueur à la première connexion d'un site Foundry. Le module n'échange qu'avec l'adresse de son réglage.
- Le portrait va de Foundry vers l'app ; l'image de l'acteur Foundry n'est jamais modifiée.
- Inventaire : un objet Foundry modifié dans l'app est mis à jour. Un objet **créé** dans l'app reste un objet de l'app (gardé dans les
  flags) ; un objet Foundry **supprimé** dans l'app y revient : le supprimer dans Foundry.

## Conversion V1 → V2

Sur place : le personnage garde son identité (jetons, droits, dossier, objets). Une copie V1 complète est archivée avant, dans le dossier
« Fiches V1 archivées » (invisible des joueurs) ; « Revenir à la fiche V1 » la remet. Dans l'app hors ligne, la conversion crée une copie.
Compétences, Endurance, Plaies, Symbioses, textes et 4 premiers pouvoirs sont repris. Le pouvoir de Symbiose
devient le concept fusionné. Branches choisies, 5e et 6e pouvoirs et Apprentissage sont recopiés dans les notes de campagne.
Restent à compléter : Organes d'Anthèse, Branche et compétence liées des Symbioses. Les Branches 2 et 3 ont des seuils décalés en V2 :
un pouvoir peut être masqué (pas effacé) tant que la compétence est trop basse ; le bilan de la conversion les liste.

## Modifier le modèle

- Une règle, un texte de passif, un seuil : modifier `app/systems/anthese-v2.js`, lancer `node tools/make-v2-template.mjs`,
  augmenter `version` dans `foundry/anthese-link/module.json`, publier, puis mettre à jour le module et le modèle dans Foundry.
- La mise en page peut être retouchée dans Foundry, **sans changer les clés**. Le module le détecte et demande avant d'écraser ces retouches.

## Tests

`node app/test-model.js` (données, modèle, fusion, conversion) ; dans `tests/`, `npm run link` : le vrai module et la vraie app dialoguent
dans Chrome, avec une **imitation** de l'API Foundry. Le 2027-01-01, essai aussi sur une copie locale du vrai serveur du MJ (Foundry 14.369, CSB 6.1.2,
tous ses modules) : 19 conversions, retour en V1 à l'identique, app intégrée en MJ et en joueur sur écran de téléphone simulé ; puis, pour la 0.3.0, synchronisation du coffre
avec demande au MJ, vue de groupe, montée guidée et mise à jour du modèle sans perte de valeur. Le 2027-01-02, pour la 0.6.0 : nef (totaux, surcharge, lignes, jet),
carte partagée vue par un joueur et suivie en direct, Endurance et Plaies cochées depuis la vue de groupe ; pour la 0.7.0 : combat avec jetons liés et non liés, tours suivis, acteur glissé de la barre latérale.

## Suite

1. Installation sur Molten et essai sur un vrai téléphone.
2. Objets créés dans l'app → vrais objets Foundry (dépend des modèles d'objets du monde).
3. Publication : textes traduisibles, images du modèle incluses dans le module.

## Constats sur l'export du serveur (2027-01-01, Foundry 14.369, CSB 6.1.2)

Lus dans le code et les données de l'export (`foundryState/`, exclu de git : licence et comptes).

- Modèle V1 du monde = `app/templates/anthese-v1.json` (292 composants identiques). 19 personnages l'utilisent  ; trois ont des jetons liés.
- Foundry sert les `.html` de `Data` en `text/plain`, interdit l'affichage en cadre (`X-Frame-Options: DENY`) et son cookie de session est
  `SameSite=Strict` : ni `app/index.html` ouvert depuis le module, ni l'app de GitHub Pages connectée au serveur ne peuvent marcher.
- D'où l'app affichée dans la page `/game`, par une iframe `srcdoc` (+ `<base>`), et `core.noCanvas` sur téléphone (`panel.js`).
- `core.noCanvas` n'existe qu'après `init` : le régler pendant `setup`, avant que la carte se prépare.
- `img.decode()` peut rester en attente quand l'onglet de Foundry est caché derrière l'app : attendre `onload`.
- Le style du monde met `pointer-events: none` sur le bloc des jauges de niveau : tout ce que le module y ajoute doit rétablir les clics.
  Essayer les boutons avec un vrai clic de souris, pas `element.click()`.
- « Unexpected non-whitespace character after JSON » apparaît deux fois au chargement du monde, même sans nef : sans rapport avec le module.
- Une formule « Uncomputable » d'initiative apparaît dans la console à l'ouverture d'une fiche, en V1 comme en V2 : sans effet.
