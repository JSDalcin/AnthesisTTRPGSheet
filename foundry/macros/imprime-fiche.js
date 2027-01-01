// Macro « Imprime-Fiche », adaptée aux fiches V1 et V2. À coller dans la macro du monde (type Script).
(async () => {
    // 1. Récupération de l'acteur (Token sélectionné ou personnage du joueur)
    const actor = canvas.tokens.controlled[0]?.actor || game.user.character;
    
    if (!actor) {
        ui.notifications.warn("Veuillez sélectionner un token ou assigner un personnage à votre joueur.");
        return;
    }

    // 2. Demande de l'action et du thème via une seule boîte de dialogue enrichie
    const dialogData = await Dialog.wait({
        title: "Exportation de la fiche de personnage",
        content: `
            <form style="display: flex; flex-direction: column; gap: 12px; margin-top: 5px;">
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <label for="exportAction" style="font-weight: bold; font-size: 13px;">Action souhaitée :</label>
                    <select id="exportAction" name="action" style="padding: 6px; border-radius: 4px; border: 1px solid #ccc;">
                        <option value="pdf">Enregistrer en PDF (Impression)</option>
                        <option value="html">Télécharger en HTML</option>
                        <option value="view">Afficher uniquement</option>
                    </select>
                </div>
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <label for="exportTheme" style="font-weight: bold; font-size: 13px;">Thème visuel :</label>
                    <select id="exportTheme" name="theme" style="padding: 6px; border-radius: 4px; border: 1px solid #ccc;">
                        <option value="light">Fond blanc (Économie d'encre / Lisible)</option>
                        <option value="dark">Fond foncé (Style Foundry original)</option>
                    </select>
                </div>
            </form>
        `,
        buttons: {
            confirm: {
                icon: '<i class="fas fa-check"></i>',
                label: "Valider",
                callback: (html) => {
                    return {
                        action: html.find('[name="action"]').val(),
                        theme: html.find('[name="theme"]').val()
                    };
                }
            },
            cancel: {
                icon: '<i class="fas fa-times"></i>',
                label: "Annuler",
                callback: () => null
            }
        },
        default: "confirm"
    });

    if (!dialogData) return;

    const exportChoice = dialogData.action;
    const isDarkTheme = dialogData.theme === "dark";

    const sys = actor.system;
    const props = sys.props || {};
    const isV2 = sys.template === "AntheseV2Modele1"; // fiche V2 du module « anthese-link »

    // Fonction pour convertir les chemins relatifs de Foundry en URLs absolues valides (pour les images)
    const getAbsoluteUrl = (path) => {
        if (!path) return '';
        if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) return path;
        const cleanPath = path.startsWith('/') ? path.substring(1) : path;
        return window.location.origin + '/' + cleanPath;
    };

    const avatarImg = getAbsoluteUrl(actor.img || "icons/svg/mystery-man.svg");
    const appearanceImg = getAbsoluteUrl(props.ApperanceImage || avatarImg);

    // 3. Extraction des compétences
    const skillsList = [
        { name: "Physique", key: "Physique" },
        { name: "Symbiose", key: "Symbiose" },
        { name: "Volonté", key: "Volonte" },
        { name: "Déplacement", key: "Deplacement" },
        { name: "Persuasion", key: "Persuasion" },
        { name: "Observation", key: "Observation" },
        { name: "Affrontement", key: "Affrontement" },
        { name: "Duperie", key: "Duperie" },
        { name: "Savoir", key: "Savoir" },
        { name: "Finesse", key: "Finesse" },
        { name: "Art", key: "Art" },
        { name: "Ressources", key: "Ressources" },
        { name: "Chance", key: "Chance" }
    ];

    let skillsHTML = skillsList.map(s => {
        const val = props[s.key] !== undefined ? props[s.key] : 0;
        return `
            <div class="skill-card">
                <span class="skill-name">${s.name}</span>
                <span class="skill-val">${val}</span>
            </div>`;
    }).join("");

    // 4. Extraction des 6 Symbioses
    const symbiosisMapping = [
        { nameKey: "SymbiosisName1", levelKey: "Symbiosis1", powerKey: "SymbiosisPower1" },
        { nameKey: "SymbiosisName1_copy5", levelKey: "Symbiosis2", powerKey: "SymbiosisPower1_copy5" },
        { nameKey: "SymbiosisName1_copy4", levelKey: "Symbiosis3", powerKey: "SymbiosisPower1_copy4" },
        { nameKey: "SymbiosisName1_copy3", levelKey: "Symbiosis4", powerKey: "SymbiosisPower1_copy3" },
        { nameKey: "SymbiosisName1_copy1", levelKey: "Symbiosis5", powerKey: "SymbiosisPower1_copy1" },
        { nameKey: "SymbiosisName1_copy2", levelKey: "Symbiosis6", powerKey: "SymbiosisPower1_copy2" }
    ];

    let symbiosesHTML = "";
    symbiosisMapping.forEach((sym, idx) => {
        const name = props[sym.nameKey]?.trim() || `Symbiose ${idx + 1}`;
        const level = props[sym.levelKey] !== undefined ? props[sym.levelKey] : "0";
        const powerDesc = props[isV2 ? `SymbiosisConcept${idx + 1}` : sym.powerKey]?.trim();
        const linked = isV2 ? [props[`SymbiosisBranch${idx + 1}`], props[`SymbiosisSkill${idx + 1}`]].filter(Boolean).join(" · ") : "";
        if (isV2 && !props[sym.nameKey]?.trim() && Number(level || 0) === 0) return; // emplacement vide

        let powerHTML = linked ? `<div class="symbiosis-power"><strong>Branche liée :</strong> ${linked}</div>` : "";
        if (powerDesc) {
            powerHTML += `<div class="symbiosis-power"><strong>${isV2 ? "Concept fusionné" : "Pouvoir"} :</strong> ${powerDesc}</div>`;
        }

        symbiosesHTML += `
            <div class="symbiosis-card">
                <h3>${name} <span class="badge">Niv. ${level} / 3</span></h3>
                ${powerHTML}
            </div>`;
    });

    // 5. Calcul dynamique des passifs débloqués selon les seuils
    const passiveDefinitions = [
        { key: "Physique", name: "Physique - Encaisser sans broncher", check: val => val > 1, getDesc: val => val > 3 ? "Endurance à 5" : "Endurance à 4" },
        { key: "Symbiose", name: "Symbiose - Veiller sur la communauté", check: val => val > 1, getDesc: val => isV2 ? `Action d'Assistance ${val > 3 ? "trois" : "deux"} fois par scène d'action` : val > 3 ? "Assistance à 5" : "Assistance à 4" },
        { key: "Volonte", name: "Volonté - Reprends-toi !", check: val => val > 1, getDesc: val => val > 3 ? "Récupérer Endurance ou Assistance (Valeur 1/2/3/4 + 1/séance)" : "Récupérer un Endurance ou Assistance (Valeur 1/2 + 1/séance)" },
        { key: "Deplacement", name: "Déplacement - Trace ta route", check: val => val > 1, getDesc: val => val > 3 ? "Trois déplacements par tour" : "Deux déplacements par tour" },
        { key: "Persuasion", name: "Persuasion - Maître de l'attention", check: val => val > 1, getDesc: val => val > 3 ? "Redirige l'attention (1/séance)" : "Attire l'attention (1/séance)" },
        { key: "Observation", name: "Observation - Voir venir le danger", check: val => val > 1, getDesc: val => val > 3 ? "Agit à l'initiative 'Rapide'" : "Agit à l'initiative 'Moyenne'" },
        { key: "Affrontement", name: "Affrontement - Déluge de coups", check: val => val > 1, getDesc: val => val > 3 ? "Trois attaques par tour" : "Deux attaques par tour" },
        { key: "Duperie", name: "Duperie - Comme un arracheur de dents", check: val => val > 1, getDesc: val => val > 3 ? "Réussite d'un mensonge (1/arc)" : "Cacher une information (1/arc)" },
        { key: "Savoir", name: "Savoir - Carte mentale", check: val => val > 1, getDesc: val => val > 3 ? "Se souvenir d'une information essentielle (1/arc)" : "Se souvenir d'un détail important (1/arc)" },
        { key: "Finesse", name: "Finesse - Mains lestes", check: val => val > 1, getDesc: val => val > 3 ? "Trois utilisations d'objets par tour" : "Deux utilisations d'objets par tour" },
        { key: "Art", name: "Art - Inspirer le groupe", check: val => val > 1, getDesc: val => val > 3 ? "Modifier un dés du pot commun (2/séance)" : "Modifier un dés du pot commun (1/séance)" },
        { key: "Ressources", name: "Ressources - Ca tombe à pic !", check: val => val > 1, getDesc: val => val > 3 ? "Obtention d'une ressource importante matérielle ou sociale (1/arc)" : "Obtention d'une ressource simple matérielle ou sociale (1/séance)" },
        { key: "Chance", name: "Chance - Coup de pot !", check: val => val > 1, getDesc: val => val > 3 ? "Relancer 2dF (1/séance)" : "Relancer 1dF (1/séance)" }
    ];

    let passivesHTML = "";
    passiveDefinitions.forEach(p => {
        const val = Number(props[p.key] || 0);
        if (p.check(val)) {
            const desc = p.getDesc(val);
            passivesHTML += `
                <div class="power-card">
                    <h3>${p.name} <span class="badge">Niveau : ${val}</span></h3>
                    <ul><li>${desc}</li></ul>
                </div>`;
        }
    });

    // 6. Visualisation Endurance & Assistance
    const physVal = Number(props["Physique"] || 0);
    const staminaKeys = ["Stamina1", "Stamina1_copy1", "Stamina1_copy1_copy1", "Stamina1_copy1_copy1_copy1", "Stamina1_copy1_copy1_copy1_copy1"];
    let staminaHTML = "";
    staminaKeys.forEach((key, idx) => {
        let visible = true;
        if (idx === 3 && physVal <= 1) visible = false;
        if (idx === 4 && physVal <= 3) visible = false;
        if (visible) {
            const checked = props[key] ? "checked" : "";
            staminaHTML += `<div class="box-item"><input type="checkbox" disabled ${checked}><label>${idx + 1}</label></div>`;
        }
    });

    const symVal = Number(props["Symbiose"] || 0);
    const assistanceKeys = ["Stamina1_copy2", "Stamina1_copy1_copy2", "Stamina1_copy1_copy1_copy2", "Stamina1_copy1_copy1_copy1_copy2", "Stamina1_copy1_copy1_copy1_copy1_copy1"];
    let assistanceHTML = "";
    assistanceKeys.forEach((key, idx) => {
        let visible = true;
        if (idx === 3 && symVal <= 1) visible = false;
        if (idx === 4 && symVal <= 3) visible = false;
        if (visible) {
            const checked = props[key] ? "checked" : "";
            assistanceHTML += `<div class="box-item"><input type="checkbox" disabled ${checked}><label>${idx + 1}</label></div>`;
        }
    });

    // 7. Visualisation Plaies
    const wounds = [
        { name: "Légère (2)", key: "WoundsText1" },
        { name: "Modérée (4)", key: "WoundsText1_copy1" },
        { name: "Lourde (6)", key: "WoundsText1_copy1_copy1" },
        { name: "Immuable (8)", key: "WoundsText1_copy1_copy1_copy1" }
    ];
    let woundsHTML = wounds.map(w => {
        const val = (props[w.key] && props[w.key].trim() !== "") ? props[w.key] : "Aucune";
        return `
            <div class="wound-card">
                <span class="wound-title">${w.name}</span>
                <span class="wound-val">${val}</span>
            </div>`;
    }).join("");

    // 8. Extraction des branches
    let branches = [];
    for (let i = 1; i <= 7; i++) {
        const b = props[`Branch${i}`]?.trim();
        if (b) branches.push(b);
    }
    const levelStr = isV2 ? props.NoeudLevel || "0" : props.LevelIndicator || "1";
    const branchesStr = !isV2 && branches.length > 0 ? ` (${branches.join(", ")})` : "";

    // 9. Extraction des pouvoirs d'Anthèse
    let powersHTML = "";
    let organsHTML = "";
    const v2Branches = [
        { title: "PowerTitleMinor1", skill: "PowerSkill1", uses: "PowerUsesNumber1", offset: 0, powers: ["PowerFirst1","PowerSecond1","PowerThird1","PowerFourth1"], organs: ["Biologie1","BiologieEvo1"] },
        { title: "PowerTitleMinor1_copy1", skill: "PowerSkill2", uses: "PowerUsesNumber1_copy1", offset: 1, powers: ["PowerFirst1_copy1","PowerSecond1_copy1","PowerThird1_copy1","PowerFourth1_copy1"], organs: ["Biologie2","BiologieEvo2"] },
        { title: "PowerTitleMinor1_copy1_copy1", skill: "PowerSkill3", uses: "PowerUsesNumber1_copy1_copy1", offset: 2, powers: ["PowerFirst1_copy1_copy1","PowerSecond1_copy1_copy1","PowerThird1_copy1_copy1","PowerFourth1_copy1_copy1"], organs: ["Biologie3","BiologieEvo3"] },
    ];
    for (const b of isV2 ? v2Branches : []) {
        const skill = props[b.skill];
        const level = Number(props[skill] || 0);
        const title = props[b.title]?.trim();
        if (!title && !skill) continue;
        const powers = b.powers.map((k, n) => ({ text: props[k]?.trim(), needs: b.offset + n + 1 })).filter((p) => p.text && level >= p.needs);
        powersHTML += `
            <div class="power-card">
                <h3>${title || "Branche d'Anthèse"} <span class="badge">Compétence : ${skill || "-"} (Utilisations : ${props[b.uses] || 0} / ${level})</span></h3>
                <ul>${powers.map((p) => `<li>${p.text}</li>`).join("") || "<li>Aucun pouvoir.</li>"}</ul>
            </div>`;
        const organs = b.organs.map((k) => props[k]?.trim()).filter(Boolean);
        if (organs.length) organsHTML += `<div class="power-card"><h3>${title || "Branche d'Anthèse"}</h3>${organs.map((o) => `<div class="text-box">${o}</div>`).join("")}</div>`;
    }
    for (let i = 1; i <= (isV2 ? 0 : 3); i++) {
        const title = props[`PowerTitleMinor1${i === 1 ? "" : `_copy${i - 1}`}`]?.trim();
        const skill = props[`PowerSkill${i}`]?.trim();
        const maxUses = props[`PowerSkill${i}`] ? (props[props[`PowerSkill${i}`]] || 0) : 0;
        const currentUses = props[`PowerUsesNumber1${i === 1 ? "" : (i === 2 ? "_copy1" : "_copy1_copy1")}`] || 0;

        if (title || skill) {
            let ranksHTML = "";
            const rankKeys = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
            
            rankKeys.forEach((rk, idx) => {
                const propKey = `Power${rk}1${i === 1 ? "" : `_copy${i - 1}`}`;
                const rankText = props[propKey]?.trim();
                if (rankText && rankText !== "X") {
                    ranksHTML += `<li><strong>Rang ${idx + 1} :</strong> ${rankText}</li>`;
                }
            });

            powersHTML += `
                <div class="power-card">
                    <h3>${title || `Pouvoir ${i}`} <span class="badge">Compétence : ${skill || "-"} (Utilisations : ${currentUses} / ${maxUses})</span></h3>
                    <ul>${ranksHTML || "<li>Aucun détail de rang.</li>"}</ul>
                </div>`;
        }
    }

    // 10. Textes de biographie et visuels
    const appearanceText = props.ApperanceText || "<p>Non renseignée.</p>";
    const backstoryText = props.BackstoryText || "<p>Non renseignée.</p>";

    // 11. Définition dynamique des variables CSS selon le choix du thème
    const cssVariables = isDarkTheme ? `
        :root { --primary: #3b3a60; --accent: #d4af37; --bg: #121214; --card-bg: #1e1e24; --card-sub: #262630; --text: #e1e1e6; --text-muted: #a1a1aa; --border: #363646; --badge-bg: #3f3f46; --badge-color: #e4e4e7; }
    ` : `
        :root { --primary: #2b2b40; --accent: #9a7b1c; --bg: #f8f9fa; --card-bg: #ffffff; --card-sub: #f3f4f6; --text: #1a1a1a; --text-muted: #555555; --border: #d1d1d6; --badge-bg: #e2e4e9; --badge-color: #2b2b40; }
    `;

    // 12. Assemblage du modèle HTML complet
    const contentHTML = `
    <!DOCTYPE html>
    <html lang="fr">
    <head>
        <meta charset="UTF-8">
        <title>Fiche de Personnage - ${actor.name}</title>
        <style>
            ${cssVariables}
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: var(--bg); color: var(--text); margin: 0; padding: 20px; }
            .sheet-container { max-width: 900px; margin: auto; background: var(--card-bg); padding: 35px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); border: 1px solid var(--border); }
            header { display: flex; align-items: center; border-bottom: 2px solid var(--primary); padding-bottom: 15px; margin-bottom: 25px; }
            header img { width: 100px; height: 100px; border-radius: 50%; object-fit: cover; border: 2px solid var(--primary); margin-right: 20px; background: var(--card-sub); }
            h1 { margin: 0; color: var(--primary); font-size: 28px; font-weight: bold; }
            .subtitle { color: var(--text-muted); font-size: 15px; margin-top: 4px; font-weight: 500; }
            .section { margin-bottom: 25px; page-break-inside: avoid; }
            .section h2 { border-bottom: 1px solid var(--border); padding-bottom: 6px; color: var(--primary); font-size: 18px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 15px; }
            
            .skills-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; }
            .skill-card { background: var(--card-sub); padding: 10px; border-radius: 6px; text-align: center; border: 1px solid var(--border); page-break-inside: avoid; }
            .skill-name { display: block; font-size: 12px; color: var(--text-muted); text-transform: uppercase; font-weight: 600; }
            .skill-val { display: block; font-size: 22px; font-weight: bold; color: var(--text); margin-top: 2px; }
            
            .gauges-container { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 15px; margin-bottom: 15px; }
            .gauge-box { background: var(--card-sub); padding: 12px; border-radius: 6px; border: 1px solid var(--border); page-break-inside: avoid; }
            .gauge-box h3 { margin: 0 0 8px 0; color: var(--primary); font-size: 14px; text-transform: uppercase; }
            .boxes-grid { display: flex; gap: 8px; flex-wrap: wrap; }
            .box-item { background: var(--card-bg); padding: 4px 8px; border-radius: 4px; display: flex; align-items: center; gap: 6px; border: 1px solid var(--border); font-weight: 600; }
            .box-item input[type="checkbox"] { accent-color: var(--primary); width: 16px; height: 16px; cursor: default; }
            
            .wounds-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
            .wound-card { background: var(--card-sub); padding: 10px; border-radius: 6px; border: 1px solid var(--border); page-break-inside: avoid; }
            .wound-title { display: block; font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px; font-weight: 600; }
            .wound-val { display: block; font-size: 13px; color: var(--text); font-weight: 600; }
            
            .symbiosis-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
            .symbiosis-card { background: var(--card-sub); padding: 10px 12px; border-radius: 6px; border-left: 4px solid var(--primary); border-top: 1px solid var(--border); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); page-break-inside: avoid; }
            .symbiosis-card h3 { margin: 0; color: var(--text); font-size: 14px; display: flex; justify-content: space-between; align-items: center; }
            .symbiosis-power { margin-top: 6px; font-size: 12px; color: var(--text); line-height: 1.4; border-top: 1px dashed var(--border); padding-top: 6px; }
            
            .power-card { background: var(--card-sub); padding: 12px 15px; border-radius: 6px; margin-bottom: 12px; border-left: 4px solid var(--primary); border-top: 1px solid var(--border); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); page-break-inside: avoid; }
            .power-card h3 { margin: 0 0 8px 0; color: var(--text); font-size: 15px; display: flex; justify-content: space-between; align-items: center; }
            .power-card ul { margin: 0; padding-left: 18px; color: var(--text); font-size: 13px; }
            .power-card li { margin-bottom: 4px; }
            
            .badge { font-size: 11px; background: var(--badge-bg); color: var(--badge-color); padding: 2px 6px; border-radius: 4px; font-weight: 600; border: 1px solid var(--border); }
            .text-box { background: var(--card-sub); padding: 12px; border-radius: 6px; line-height: 1.5; font-size: 13px; color: var(--text); border: 1px solid var(--border); }
            .appearance-container { display: flex; gap: 15px; align-items: flex-start; }
            .appearance-container img { width: 160px; border-radius: 6px; object-fit: cover; border: 1px solid var(--border); }
            
            @media print {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                body { background: ${isDarkTheme ? '#121214' : '#ffffff'} !important; color: ${isDarkTheme ? '#e1e1e6' : '#000000'} !important; padding: 0 !important; }
                .sheet-container { box-shadow: none !important; border: none !important; padding: 0 !important; width: 100% !important; max-width: 100% !important; background: ${isDarkTheme ? '#1e1e24' : '#ffffff'} !important; }
            }
        </style>
    </head>
    <body>
        <div class="sheet-container">
            <header>
                <img src="${avatarImg}" alt="${actor.name}">
                <div>
                    <h1>${actor.name}</h1>
                    <div class="subtitle">${isV2 ? "Nœud" : "Branches : Niveau"} ${levelStr}${branchesStr}</div>
                </div>
            </header>

            <div class="section">
                <h2>Compétences</h2>
                <div class="skills-grid">
                    ${skillsHTML}
                </div>
            </div>

            <div class="section">
                <h2>Jauges &amp; Santé</h2>
                <div class="gauges-container">
                    <div class="gauge-box">
                        <h3>Endurance</h3>
                        <div class="boxes-grid">${staminaHTML}</div>
                    </div>
                    ${isV2 ? "" : `<div class="gauge-box">
                        <h3>Assistance</h3>
                        <div class="boxes-grid">${assistanceHTML}</div>
                    </div>`}
                </div>
                <h3 style="margin: 10px 0 8px 0; font-size: 14px; color: var(--primary); text-transform: uppercase;">Plaies</h3>
                <div class="wounds-grid">
                    ${woundsHTML}
                </div>
            </div>

            <div class="section">
                <h2>Symbioses</h2>
                <div class="symbiosis-grid">
                    ${symbiosesHTML}
                </div>
            </div>

            <div class="section">
                <h2>Passifs de compétences débloqués</h2>
                ${passivesHTML || "<p class='text-box'>Aucun passif débloqué.</p>"}
            </div>

            <div class="section">
                <h2>${isV2 ? "Branches" : "Arbres"} d'Anthèse &amp; Pouvoirs</h2>
                ${powersHTML || "<p class='text-box'>Aucun pouvoir renseigné.</p>"}
            </div>

            ${organsHTML ? `<div class="section"><h2>Organes d'Anthèse</h2>${organsHTML}</div>` : ""}

            <div class="section">
                <h2>Apparence</h2>
                <div class="appearance-container">
                    <img src="${appearanceImg}" alt="Apparence">
                    <div class="text-box" style="flex: 1;">${appearanceText}</div>
                </div>
            </div>

            <div class="section">
                <h2>Histoire</h2>
                <div class="text-box">${backstoryText}</div>
            </div>
        </div>
    </body>
    </html>
    `;

    // 13. Exécution de l'action choisie
    if (exportChoice === "html") {
        const blob = new Blob([contentHTML], { type: "text/html" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `Fiche de Personnage - ${actor.name}.html`;
        a.click();
        URL.revokeObjectURL(a.href);
        ui.notifications.info(`Fiche téléchargée : Fiche de Personnage - ${actor.name}.html`);
    } else {
        const printWindow = window.open("", "_blank");
        if (printWindow) {
            printWindow.document.open();
            printWindow.document.write(contentHTML);
            printWindow.document.close();

            if (exportChoice === "pdf") {
                printWindow.onload = () => {
                    setTimeout(() => {
                        printWindow.print();
                    }, 300);
                };
            }
        } else {
            ui.notifications.error("Le navigateur a bloqué la fenêtre surgissante. Veuillez autoriser les pop-ups pour Foundry VTT.");
        }
    }
})();