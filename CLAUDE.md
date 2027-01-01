# FicheRPG App — contexte du projet

## Objectif
App Android (hors Play Store) pour mon TTRPG maison, en complément de ma fiche de personnage
déjà fonctionnelle sur Foundry VTT v14 avec le système **Custom System Builder (CSB)**.
Usage principal : séances en présentiel.

## Deux modes
1. **Mode Création (MJ)** : créer des versions mobiles de mes fiches, remplissables à la main
   ET assistées par IA (mon système repose sur la création libre et beaucoup de concepts).
   Import des exports JSON Foundry/CSB pour ne pas tout ressaisir.
2. **Mode Joueur** : « coffre » de fiches partagées par le MJ ; les joueurs consultent leur fiche,
   gèrent PV/ressources et font les lancers de dés depuis la fiche (pseudo-Foundry), avec historique.

## Architecture retenue (proposée, à confirmer)
- PWA (HTML/JS, hors-ligne, stockage local) → installable via Chrome.
- APK via **Capacitor**, compilé dans le cloud avec **GitHub Actions** (pas de Java/SDK Android
  sur le téléphone ; seuls Node et Git sont disponibles).
- IA : API Claude avec ma propre clé, stockée localement sur le téléphone.
- Partage : d'abord fichier JSON / QR code (sans serveur) ; coffre en ligne (Firebase/Supabase) plus tard éventuellement.

## Arborescence
- `fiches/` : exports JSON Foundry (CSB) de référence — 2 fiches déposées par moi.
- `app/` : code de l'application.

## Environnement / pièges connus
- Développement sur Android dans VSCodroid. Dossier : `/sdcard/Documents/FicheRPG-App`.
- Restriction Android (scoped storage) : VSCodroid peut ne pas voir les fichiers déposés par une
  autre app (Fichiers, Chrome…). Si `fiches/` paraît vide : vérifier l'autorisation
  « Accès à tous les fichiers » pour VSCodroid, sinon me demander de coller le contenu des JSON.
- Le dossier n'est pas dans les répertoires de travail par défaut : utiliser des chemins absolus.
- **Vérifié** : les fichiers déposés par une autre app (JSON, docx…) sont invisibles, même dans
  `fiches/`. Solution qui marche : créer le fichier depuis l'explorateur VSCodroid et y coller le contenu.
- Git : `safe.directory` ajouté (config globale) pour les deux chemins du dossier.
- RAM très limitée : réglages d'allègement dans `.vscode/settings.json` (ESLint coupé tant que `app/` est vide).

## Analyse de `fiches/Exemple1.json` (personnage « Garguelin », CSB 6.0.1)
Acteur complet : `system.props` = valeurs, `system.header`/`system.body` = arbre de composants CSB.
- **Dés** : chaque compétence lance `${[!4dF + ${Compétence}$]}$` → **4dF + valeur** (dés Fate −/0/+).
- **13 compétences** (0–6, boutons radio) : Physique, Symbiose, Volonté, Déplacement, Persuasion,
  Observation, Affrontement, Duperie, Savoir, Finesse, Art, Ressources, Chance.
- **Passifs** : débloqués à **2** dans la compétence (effet de base), améliorés à **4** (ex. Physique 4 → Endurance à 5).
  Les passifs non débloqués ne sont pas affichés.
- **Initiative** : Observation ≥ 4 HAUTE, ≥ 2 MOYENNE, sinon BASSE.
- **Santé** : Endurance (5 cases), Assistance (5 cases), Plaies Légère(2)/Modérée(4)/Lourde(6)/Immuable(8) (texte).
- **Progression** : SymbioseLevel (0–18), BrancheLevel (0–7), Branches (7 choix parmi table `branches_perso`),
  Symbioses (6 : nom + rang 0–3 + pouvoir), Apprentissage (compétence + XP max = (niveau+1)×3).
- **Arbres d'Anthèse** (3 pouvoirs) : titre, compétence liée, utilisations max = valeur de la compétence, textes HTML.
- **Extras** : apparence, histoire, notes de campagne (HTML) ; inventaire = items Foundry (catégorie, valeur, équipé).
- Images référencées (`assets/...`) : chemins Foundry, non inclus dans l'export.

## Règles de dés (confirmées)
- Le `!` dans `[!4dF…]` ne sert à rien.
- Lecture du résultat (opposition ou paliers) décidée par le MJ sur le moment → **rien à coder**.
- Critiques : basés sur X paliers de réussite, formule pas encore choisie → ne pas coder pour l'instant.
- **Pot commun** : on peut échanger un dé de son jet avec un dé du pot au milieu de la table
  (module Foundry existant). Dans l'app : toucher un dé → le remplacer par −/0/+ ou le relancer.

## Règles de création (confirmées)
- Le joueur choisit **1 Branche** dans la liste ; **1 compétence à 2** et **3 compétences à 1** ;
  **2 Symbioses au rang 1** (il décide qui elles sont) ; il crée le **concept de son Arbre de pouvoirs**.
- Entonnoir : Branche ⊃ concept de l'Arbre ⊃ pouvoirs.
- Un pouvoir = une phrase ou un concept simple, **sans règle chiffrée** ; le joueur propose un usage,
  le MJ fixe la difficulté du jet.
- **Arbre** = nom (c'est son concept, ex. CROQUEMITAINE) + compétence liée ; **nombre de pouvoirs de
  l'Arbre = valeur de la compétence liée** (formule CSB `ref(PowerSkillN) > k`).
- Départ : **BrancheLevel 1** (= nombre de Branches), **SymbioseLevel 2** (= total des points de Symbiose).
- Formules de visibilité CSB reprises : Endurance/Assistance 3 cases + 1 si compétence > 1 + 1 si > 3 ;
  pouvoir de Symbiose visible au rang 3 ; Branches visibles selon BrancheLevel.
- ⚠ Modèle CSB actuel : Arbre 2 n'affiche pas `PowerFirst1_copy1` et Arbre 3 ni First ni Second
  (seuils décalés, copier-coller) → à corriger dans la V2 du modèle.
- Implémenté : bouton « Créer un personnage » (formulaire en 6 étapes, `M.CREATION`, `M.createActor`).
  Base = `app/templates/anthese-v1.json`, vierge généré depuis Garguelin par `node tools/make-blank.mjs`.
- **Montée de Branche** (confirmé) : Branche suivante **libre** (on peut reprendre la même = un niveau de plus dans cette Branche) ; **+1 dans 4 compétences
  différentes** ; **nouvel Arbre** jusqu'à la 3e Branche (3 Arbres max), puis dès la 4e on **fait évoluer
  l'Arbre de son choix**. Si la compétence liée d'un Arbre monte, il gagne un pouvoir à décrire.
- **Symbioses** : autant de points que le niveau de Symbiose, répartis librement (rang 3 max, 6 Symbioses max).
- Implémenté : formulaire Branche par Branche (`M.creationSteps`, `M.stepErrors`, `M.newCreation`,
  `M.setBranchCount`) : Identité (nb de Branches, niveau de Symbiose) → pour chaque Branche :
  Branche / Compétences / Arbre (ou évolution) → Symbioses → Récapitulatif.
- (V1) Question ouverte, résolue en V2 par la seconde Biologie : que signifie concrètement « faire évoluer un Arbre » (aujourd'hui : on peut
  renommer / réécrire l'Arbre choisi et changer sa compétence liée) ?

## Modèle V2 (confirmé le 2026-12-22, construit dans l'app AVANT Foundry)
- Compétences, Santé, textes, inventaire : **inchangés** (mêmes clés qu'en V1).
- **Assistance retirée** de la V2 (`ASSISTANCE: null`, demandé le 2027-01-01) : Endurance seule. Passif de Symbiose = action d'Assistance
  2 fois (à 2) puis 3 fois (à 4) par **scène d'action**. La V1 (modèle Foundry) garde ses cases.
- Les **utilisations de pouvoirs** ne se rechargent pas par séance : autre méthode, à définir par l'utilisateur plus tard.
- **Apprentissage retiré** de la V2 (`LEARNING: null`, demandé le 2027-01-01) ; la V1 le garde.
- Niveaux de Branche → **Nœuds** (`NoeudLevel`, 6 max). La liste des Branches (Outilleur, Décuplé…) disparaît :
  affichée seulement comme « Exemples de Ramure » dans l'assistant.
- Arbres d'Anthèse → **Branches d'Anthèse** (3) : **4 pouvoirs**, seuils décalés : Branche 1 → pouvoirs à 1..4
  dans la compétence liée, Branche 2 → 2..5, Branche 3 → 3..6 (`offset` dans `POWERS`).
- Chaque Branche d'Anthèse a une **Biologie** (transformation physique, `Biologie<n>`). Nœuds 1-3 : nouvelle Branche
  d'Anthèse ; **Nœuds 4-6** : une Branche **qui n'a pas encore évolué** évolue (`Evolution<n>`) → **seconde
  Biologie** (`BiologieEvo<n>`). Reste de la création comme en V1.
- **Symbioses V2** (confirmé le 2026-12-27) : se lier à une Branche d'un autre personnage (`SymbiosisBranch<n>`,
  `SymbiosisSkill<n>`) → **rang 1 : +1 dans la compétence liée** (ajouté à la valeur, `S.symbiosisSkills`) ; rangs 2-3 : rien.
  Plus de pouvoir de Symbiose → **concept fusionné au rang 3** (`SymbiosisConcept<n>`) + Branche fusionnée du personnage (`SymbiosisOwnBranch<n>`, nom) + la
  Branche du symbiote vers laquelle il tend. Étape Symbioses **juste après l'Identité**
  (`CREATION.symbiosesFirst`) car ses points comptent dès le Nœud 1.
- **Compétences V2** : Nœud 1 = **une à 2 et deux à 1** ; Nœuds suivants = **+1 dans 3** compétences différentes (max 6).
- **Onglet « Anthèse »** (V2, app et Foundry ; demandé le 2027-01-01, pour ne pas multiplier les onglets) : chaque Branche avec ses pouvoirs puis son Organe (`organBlock`). À l'écran,
  Biologie = « Organe d'Anthèse » et seconde Biologie = « Organe après évolution » (`TERMS.organ`, `TERMS.organEvolution`) ;
  **clés inchangées** (`Biologie<n>`, `BiologieEvo<n>`, `Evolution<n>`), et le contexte de l'IA garde le mot « Biologie ».
- V1 et V2 **coexistent** (choix du modèle à la 1re étape de l'assistant) ; à terme la V2 remplacera la V1.
- **Modèle CSB V2 généré** depuis `systems/anthese-v2.js` (`node tools/make-v2-template.mjs`, à relancer après tout changement de règle ;
  la CI le vérifie), id `AntheseV2Modele1`. Les fiches V2 s'exportent vers Foundry (`slimStore` : mise en page prise dans le vierge).
- **Lien Foundry** (demandé le 2027-01-01) : module `foundry/anthese-link` : l'app est affichée DANS Foundry
  (les acteurs sont le coffre, `app/store.js`), plein écran sur téléphone ; conversion V1 → V2 **sur place** avec archive. Tout est dans
  `docs/foundry.md`. `app/foundry.js` est partagé avec le module. « Synchroniser mon coffre » (`F.syncPlan`, `syncDialog`), demandes au MJ (`requests.js`),
  montée guidée et vue de groupe ouvertes depuis Foundry (`openPanel(acteur, "level" | "symbiosis" | "group")`). Foundry du MJ : en ligne chez Molten, seule instance ; publication du système plus tard.

## Fiche de nef (demandée le 2026-12-27, règles encore approximatives)
- **« un nef »** (masculin dans l’univers du MJ) = navire volant ; fiche « puzzle » de slots. `systems/nef-v1.js` (`kind: "ship"`, hors choix de modèle de personnage).
- **Coque** : type, apparence, nombre de slots (`CoqueSlots`, valeur estimée par le MJ).
- **Voilure** (`Voilures` : nom, slots ≥ 1, vitesse, description) : vitesse du nef = somme des voiles.
- **Navigateur** (`NavNom`, `NavBranche`, `NavCompetence`, `NavValeur`, `NavPouvoirs`) : jet 4dF + valeur ;
  ne prend pas de slot ; copiable depuis une Branche d'un personnage du coffre.
- **Arsenal** (`Arsenal` : type Faune/Flore, nom, slots ≥ 1 (1 par défaut), pouvoir libre).
- Jauge de cases colorées en tête de chaque onglet, surcharge signalée (pas bloquée).
- **Dans Foundry** (demandé le 2027-01-02) : modèle CSB `AntheseNefModel1` généré par `node tools/make-nef-template.mjs` (à relancer après tout changement,
  vérifié par la CI) ; listes ⇄ tableaux dynamiques par `NEF.propsFromActor` / `propsToActor`. Export au format Foundry.

## Assistant IA (contexte fourni le 2026-12-22)
- Contexte d'Anthèse donné par le MJ dans `app/ai-context.js` (univers, règles des Branches/Biologies,
  exemples CROQUEMITAINE et SERPENT DES DÉSIRS, style : concis, efficace, puissant ; pas poétique/alambiqué).
- Attendu : idées de Branches, pouvoirs, Biologies (et ce qui mène à l'évolution), apparence cohérente
  avec les Biologies ; reformulation des pouvoirs en effets simples et clairs.
- `app/ai.js` : `buildRequest`/`parseReply` purs (testés), `ask()` charge `vendor/anthropic-sdk.mjs`
  (SDK officiel, bundle esm.sh, pas de build possible sur le téléphone) ; modèle `claude-opus-5-6`,
  sorties JSON structurées, `fallbacks: "default"`. Clé dans localStorage `ficherpg.ai.key`
  (bouton « ✨ Assistant IA » du coffre), boutons ✨ seulement si une clé est enregistrée.

## État d'avancement
- **v0.1 en ligne** et validée. Code dans `app/` (HTML/JS sans dépendance ni build).
- **Architecture** :
  - `model.js` : moteur commun (Foundry ⇄ fiche, personnage vierge, dés, `isSafePortrait`).
  - `systems/anthese-v2.js` : config V2 (dérivée de la V1) ; vocabulaire affiché via `S.TERMS`.
  - `systems/anthese-v1.js` : **tout ce qui dépend de la fiche** (clés CSB, compétences, passifs, santé,
    Arbres, règles de création). Config `ANTHESE_V1` + `defineAnthese(config)` → une V2 = config modifiée.
  - `systems/index.js` : répertoire des modèles, `detectSystem` (via `system.template`), `importAny`, `makeBlank`.
    Chaque fiche garde `sheet.system` ; dans `app.js`, `S` = modèle de ce qui est affiché (`syncSystem()`).
  - `share.js` : partage QR (diff vs vierge → deflate → base45 → QR « FR1:lot:n:total: » de ~600 car.).
  - `app.js` (UI), `style.css`, `sw.js` (hors-ligne : **incrémenter `CACHE` et compléter `ASSETS`**).
  - `vendor/` : qrcode-generator (MIT), jsQR (Apache-2.0, chargé seulement sans BarcodeDetector).
- Coffre : filtre par catégorie (Tout / Personnages / Nefs, si les deux existent) et **dossiers** libres
  (`sheet.folder`, bouton 📁 de la carte ; dossiers repliables, état dans `ficherpg.folders.closed` ; renommer à vide = retirer).
- Coffre : vues **Toutes / Récentes / Épinglées** (`ficherpg.sheets.recent`, 12 max, et `ficherpg.sheets.pinned` : listes d'ids
  locales, hors export) et recherche par nom ou dossier (sans casse ni accents, ouvre les dossiers repliés). Pendant la frappe,
  seul `#vault-results` est redessiné : ne pas re-rendre le champ (casse la saisie prédictive Android).
- Le **pot commun de dés reste physique** : pas de pot numérique. Mode Séance (contrôles agrandis + écran actif) essayé puis
  retiré à la demande de l'utilisateur, jugé inutile : ne pas le reproposer.
- `extras.js` (pur, testé) : montée de niveau, compteurs des passifs, sauvegarde, liens de Symbiose, couleurs.
- **Données propres à l'app** sur la fiche, hors `props` : `color`, `colorAuto`, `uses` (passifs), `journal`, `art` (illustrations des
  organes, par clé `Biologie<n>`…). Liste `M.EXTRA_KEYS`, contrôlées par `M.cleanExtras` à l'import ; exportées (`flags.ficherpg`), pas dans les QR.
- **Montée de niveau guidée** (onglet Évolution) : réutilise les vues de l'assistant avec `ui.wizard.level` ; `X.levelDraft` reconstruit une
  « création » depuis la fiche, `X.applyLevel` n'écrit que ce qui change. Plus souple que la création : n'exige que ce qui est nouveau.
- **Point de Symbiose guidé** (demandé le 2027-01-01, symétrique du Nœud) : `X.symbiosisDraft/Steps/Errors`, `X.applySymbiosis`, `ui.wizard.sym`. Choix du lien → lien
  (+1 dans la compétence liée) ou fusion (rang 3) → pouvoirs débloqués → récapitulatif. Un point déjà gagné mais pas placé (`symFree`) est placé sans monter le niveau.
- **Passifs limités** : lus dans leur texte (`(2/scène)`, `(1/séance)`, `(1/arc)`) ; bouton « Recharger » (scène ⊂ séance ⊂ arc), pouvoirs exclus.
- **Paliers des passifs** : `tierOf` (1 à 2, 2 à 4) → ornement autour de la valeur (`skillValue`), médaillon (`emblem`), éclosion jouée une fois (`ui.bloom`).
- **Icônes** : SVG au trait (`ICONS`, `icon()`). **Pas d'emoji dans l'interface** (demande de l'utilisateur, vérifié par les tests).
- **Sauvegarde complète** du coffre (format `ficherpg-backup`, sans la clé API) ; restauration par « Importer un fichier ».
- **Annuler** : `undoable(label, fn)` ou `offerUndo` ; l'offre disparaît au prochain enregistrement (`persist`).
- **Vue de groupe** (`ui.group`) : état des personnages et carte des Symbioses, par dossier ou pour tout le coffre.
- **Écran du MJ** (vue de groupe, État) : Endurance et Plaies modifiables sans ouvrir la fiche (`g-check`, `data-gbind`).
- **Groupe temporaire et combat** (demandés le 2027-01-02) : la vue de groupe montre le Coffre, un groupe temporaire (`PICK`, clés dans `ficherpg.group.pick`,
  glisser à la souris, au doigt ou depuis l'onglet Acteurs de Foundry) ou le combat affiché dans Foundry (`COMBAT`, `scripts/combat.js`). Un jeton **non lié**
  a son propre état : il arrive comme une fiche `sheet.token`, hors du coffre (`vaultSheets()`), et disparaît à la fin du combat.
- **Carte partagée** : le MJ choisit ce que voient les joueurs (`X.cleanShare`, `X.sharedMap`, `shareCard`) ; en direct dans Foundry (`scripts/share.js`),
  en image hors ligne (`mapImage`). Ne jamais y mettre autre chose que noms, couleurs, miniatures et liens cochés.
- **Chronique** (`X.chronicle`, vue `chronicle`, ouverte depuis l'onglet Évolution, le journal (Perso) ou le menu d'un acteur Foundry) : frise tirée du journal ; lit les textes écrits par les montées
  (« Nœud 2. +1 en… Éclosion de… ») : changer ces textes demande d'adapter `X.chronicle`. Notes datables.
- **Thèmes** Nuit / Herbier (`ficherpg.theme`, `[data-theme="herbier"]`) : tout texte sur accent utilise `--on-gold` ; `accentFrom(color, light)`.
- **Fond de fiche** (`backdrop`) : liane qui pousse avec les Nœuds (gauche) et la Symbiose (droite).
- **Carte des Symbioses** (demandée le 2027-01-02) : réseau entier, ou étoile autour d'un personnage (`focus`, `depth`, filtre `rank`). `X.symbiosisView` et
  `X.symbiosisLayout` sont purs et testés ; `placeMap()` écrit les positions dans le SVG sans le refaire (glisser, zoom). Ouverte aussi depuis
  l'onglet Évolution (`map-open`, le retour revient à la fiche) et le menu d'un acteur Foundry (`openPanel(acteur, "group")`).
- **Police des titres** : l'utilisateur veut Thunder Kingdom, dont la licence **interdit la mise en ligne** (dépôt public) → jamais dans le dépôt ;
  elle est chargée depuis un fichier sur chaque appareil (`FONT_KEY`, carte du coffre) ou si elle est installée. Défaut : Cinzel Decorative (OFL).
- **Tailles de texte** : base fluide (`html`, 14,5 px à 360 px de large) et `fitTitles()` qui réduit chaque nom jusqu'à tenir en N lignes (liste `FIT`).
- **Apparence** : la couleur de la fiche remplace `--gold` (`themeVars`, contraste garanti par
  `X.accentFrom`) ; bandeau d'identité sur le premier onglet ; plante SVG (`plantSvg`) : bouton = Branche, fleur = Branche évoluée.
- Coffre en tuiles ; les actions d'une fiche sont dans le menu ⋯ (`sheetMenu`).
- Fonctions : coffre (import fichier/collage/QR, export Foundry, partage QR, suppression), onglets
  Compétences, Santé, Arbres, Évolution, Perso (portrait, notes, inventaire), Jets ; mode édition ✎ ;
  création guidée Branche par Branche ; portrait (image locale réduite à 320 px, webp, stocké dans la fiche,
  exporté dans `flags.ficherpg.portrait`, non transmis par QR).
- **Export compatible Foundry** : acteur CSB d'origine conservé (`ficherpg.foundry.<id>`) ; export = cet
  acteur avec `system.props` mis à jour + inventaire/portrait de l'app dans `flags.ficherpg`.
- **Icône** : la fleur d'un passif épanoui, générée (SVG et PNG) par `node tools/make-icons.mjs`.
- Test du lien : `cd tests && npm run link` (Chrome, imitation de Foundry).
- Tests : `node app/test-model.js` (modèle, export, création, QR, portrait, V2, nef ; fixture synthétique dans
  `tests/fixtures/`). Test d'interface dans un DOM simulé : `cd tests && npm ci && npm run ui` (happy-dom).
  Mode IA (`AI=1`) : nécessite un faux `vendor/anthropic-sdk.mjs` dans une copie de l'app (non versionné).
- Tester en local : `cd app && python3 -m http.server 8080` puis Chrome → `http://localhost:8080`.

## Informations encore attendues
1. Retour de l'installation du module sur Molten et sur un vrai téléphone.
2. Formule des critiques (plus tard).
3. Retour sur la qualité des suggestions de l'IA (ajuster `app/ai-context.js`).

## Publication
- Dépôt : https://github.com/JSDalcin/AnthesisTTRPGSheet (public, branche `main`, auteur git « Aède »).
- App en ligne (v0.1 validée par l'utilisateur) : https://jsdalcin.github.io/AnthesisTTRPGSheet/
  — publiée par `.github/workflows/pages.yml` à chaque push sur `main` (Pages : source « GitHub Actions »).
- `fiches/` et `foundryState/` (export du serveur : licence, comptes) sont exclus de git. Push : l'utilisateur tape `git push` lui-même
  (jeton classic `repo` + `workflow`) — ne jamais demander de coller un jeton dans la conversation.

## Feuille de route (mise à jour le 2026-12-22)
1. ✅ Définitions de modèle (`systems/`).
2. ✅ Partage par QR code.
3. ✅ Portrait du personnage. Pas d'accès automatisé au site Czepeku (pas d'API, contenu sous licence
   d'abonnement) → le MJ télécharge lui-même le token et le choisit comme image.
4. ✅ **V2 de la fiche** dans l'app et dans Foundry. App intégrée au module, essayée sur une copie locale du serveur. Reste : Molten (`docs/foundry.md`, « Suite »).
5. ✅ **Assistant IA de création** (dans l'assistant de création, clé API locale). À tester avec une vraie clé.
6. ✅ Fiche de nef (en test) : à affiner quand les règles seront fixées (vitesse de base de la coque ? slots du navigateur ?).
7. Plus tard : APK Capacitor, coffre en ligne, formule des critiques, conversion V1 → V2 d'une fiche existante.

## Préférences
- Réponses en français.
