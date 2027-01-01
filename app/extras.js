// Fonctions annexes de la fiche, sans DOM (testées par test-model.js) :
// montée de niveau guidée, compteurs des passifs, sauvegarde du coffre, liens de Symbiose, couleurs.
import { num, newId, textToHtml, APP_FORMAT } from "./model.js";
import * as I from "./systems/index.js";

// --- Montée de niveau (Nœud en V2, Branche en V1) ---------------------------
// On réutilise le formulaire de création : d = « création » dont les niveaux passés sont déjà remplis
// avec la fiche, et dont le dernier (index b) est le nouveau niveau.
export const levelOf = (S, props) => num(props[S.BRANCH_LEVEL]);
export const canLevelUp = (S, props) => !!S.CREATION && levelOf(S, props) >= 1 && levelOf(S, props) < S.CREATION.maxBranches;

// toText : conversion HTML → texte (fournie par l'interface) ; count = niveaux du brouillon, le nouveau compris
export function levelDraft(S, sheet, toText, count = levelOf(S, sheet.props) + 1) {
  const p = sheet.props;
  const b = Math.min(levelOf(S, p), count);
  const d = S.setBranchCount(S.newCreation(), count);
  d.name = sheet.name;
  d.concept = toText(p[S.TEXTS.backstory]);
  d.appearance = toText(p[S.TEXTS.appearance]);
  d.symbioses = []; // leurs bonus sont déjà dans les compétences de la fiche
  for (const s of S.SKILLS) if (num(p[s.key])) d.branches[0].skills[s.key] = num(p[s.key]);
  if (S.BRANCH_SLOTS) for (let i = 0; i < b; i++) d.branches[i].branch = p[S.BRANCH_SLOTS[i]] ?? "";
  d.trees = d.trees.map((_, i) => {
    const t = S.POWERS[i];
    return {
      name: String(p[t.title] ?? "").trim(),
      skill: p[t.skill] ?? "",
      powers: t.texts.map((k) => toText(p[k])),
      bio: t.biology ? toText(p[t.biology[0]]) : "",
      bio2: t.biology ? toText(p[t.biology[1]]) : "",
    };
  });
  const evolved = d.trees.map((_, i) => i).filter((i) => S.POWERS[i].evolved && p[S.POWERS[i].evolved]);
  evolved.slice(0, b).forEach((i, j) => (d.branches[j].evolve = i));
  return d;
}

export function levelSteps(S, d) {
  const b = d.branches.length - 1;
  const steps = [];
  if (S.BRANCH_SLOTS?.length) steps.push({ type: "branch", b, label: `${S.TERMS.level} ${b + 1}` });
  steps.push({ type: "skills", b, label: `Compétences +${S.CREATION.branchSkillPoints}` });
  steps.push({ type: "tree", b, label: b < S.CREATION.maxTrees ? `${S.TERMS.tree} ${b + 1}` : "Évolution" });
  steps.push({ type: "levelrecap", b, label: "Récapitulatif" });
  return steps;
}

// Plus souple qu'à la création : seul ce qui est nouveau est exigé, une fiche incomplète n'est pas bloquée
export function levelErrors(S, d, step) {
  if (step.type !== "tree") return step.type === "levelrecap" ? [] : S.stepErrors(d, step);
  const { b } = step;
  const T = S.TERMS;
  const C = S.CREATION;
  const isNew = b < C.maxTrees;
  const i = isNew ? b : d.branches[b].evolve;
  const done = C.evolveOnce ? S.evolvedTrees(d, b - 1) : new Set();
  if (i == null) return d.trees.every((_, k) => done.has(k)) ? [] : [`Choisis ${T.aTree} à faire évoluer.`];
  if (!isNew && done.has(i)) return [`Choisis ${T.aTree} qui n'a pas encore évolué.`];
  const e = [];
  const t = d.trees[i];
  const skills = S.creationSkills(d, b);
  const label = t.name.trim() || `${T.tree} ${i + 1}`;
  if (!t.name.trim()) e.push(`Donne un nom (concept) à ${T.theTree} ${i + 1}.`);
  if (!t.skill) e.push(`${label} : choisis la compétence liée.`);
  else if (!skills[t.skill]) e.push(`${label} : la compétence liée doit être au moins à 1.`);
  const missing = t.powers.slice(0, S.creationTreeCount(t, skills, i)).filter((x) => !x.trim()).length;
  if (missing) e.push(`${label} : ${missing} pouvoir(s) à décrire.`);
  if (S.POWERS[i].biology) {
    if (isNew && !t.bio.trim()) e.push(`${label} : décris son ${T.organ} (transformation physique).`);
    if (!isNew && !t.bio2.trim()) e.push(`${label} : décris son ${T.organEvolution}.`);
  }
  return e;
}

// Passifs éveillés ou épanouis quand la compétence k arrive à la valeur v
function passiveLines(S, k, v) {
  const first = v === S.PASSIVE_UNLOCK_MIN;
  return S.PASSIVES[k] && (first || v === S.PASSIVE_THRESHOLD + 1) ? [`Passif ${first ? "éveillé" : "épanoui"} : ${S.PASSIVES[k].name}`] : [];
}

// Ce que change la montée, en phrases courtes (récapitulatif et journal)
export function levelSummary(S, d) {
  const b = d.branches.length - 1;
  const skills = Object.keys(d.branches[b].skills).map((k) => S.skillLabel(k));
  const lines = [];
  if (d.branches[b].branch) lines.push(`Branche : ${d.branches[b].branch}`);
  lines.push(`+1 en ${skills.join(", ")}`);
  const i = b < S.CREATION.maxTrees ? b : d.branches[b].evolve;
  if (i != null) lines.push(`${b < S.CREATION.maxTrees ? "Éclosion" : "Évolution"} de ${d.trees[i].name.trim().toUpperCase()}`);
  const before = S.creationSkills(d, b - 1);
  for (const k of Object.keys(d.branches[b].skills)) lines.push(...passiveLines(S, k, (before[k] ?? 0) + 1));
  return lines;
}

// Applique la montée à la fiche ; before = brouillon d'origine : un texte non modifié garde sa mise en forme
export function applyLevel(S, sheet, d, before) {
  const p = sheet.props;
  const b = d.branches.length - 1;
  const lines = levelSummary(S, d);
  p[S.BRANCH_LEVEL] = String(b + 1);
  if (S.BRANCH_SLOTS) p[S.BRANCH_SLOTS[b]] = d.branches[b].branch;
  for (const [k, v] of Object.entries(d.branches[b].skills)) p[k] = String(num(p[k]) + v);
  applyTrees(S, p, d, before);
  const evolve = d.branches[b].evolve;
  if (b >= S.CREATION.maxTrees && evolve != null && S.POWERS[evolve].evolved) p[S.POWERS[evolve].evolved] = true;
  addJournal(sheet, `${S.TERMS.level} ${b + 1}. ${lines.join(". ")}.`, "level");
  return lines;
}
function applyTrees(S, p, d, before) {
  d.trees.forEach((t, i) => {
    const slot = S.POWERS[i];
    const old = before.trees[i];
    const text = (key, now, was) => {
      if (now.trim() !== was.trim()) p[key] = textToHtml(now.trim());
    };
    if (t.name.trim() !== old.name) {
      const title = t.name.trim().toUpperCase();
      // La fusion d'une Symbiose cite la Branche par son nom
      for (const sy of S.SYMBIOSES) if (sy.own && old.name && p[sy.own] === old.name) p[sy.own] = title;
      p[slot.title] = title;
    }
    if (t.skill !== old.skill) p[slot.skill] = t.skill;
    slot.texts.forEach((k, j) => text(k, t.powers[j], old.powers[j]));
    if (slot.biology) {
      text(slot.biology[0], t.bio, old.bio);
      text(slot.biology[1], t.bio2, old.bio2);
    }
  });
}

// --- Un point de Symbiose de plus, guidé ------------------------------------
// Même formulaire : d = brouillon de la fiche actuelle, d.symbioses = les emplacements de la fiche (rank = rang actuel),
// d.pick = celui qui reçoit le point. Un point déjà gagné mais pas encore placé est placé sans monter le niveau.
const symSpent = (S, p) => S.SYMBIOSES.reduce((n, sy) => n + num(p[sy.rank]), 0);
export const symFree = (S, p) => Math.max(0, num(p[S.SYMBIOSIS_LEVEL]) - symSpent(S, p));
export const symNext = (S, p) => num(p[S.SYMBIOSIS_LEVEL]) + (symFree(S, p) ? 0 : 1);
export const canSymbiosisUp = (S, p) =>
  !!S.CREATION && levelOf(S, p) >= 1 && symNext(S, p) <= S.CREATION.maxSymbiosisLevel && S.SYMBIOSES.some((sy) => num(p[sy.rank]) < S.SYMBIOSIS_RANK_MAX);

export function symbiosisDraft(S, sheet, toText) {
  const p = sheet.props;
  const d = levelDraft(S, sheet, toText, Math.max(1, levelOf(S, p)));
  d.skills = { ...d.branches[0].skills }; // valeurs actuelles, bonus des Symbioses compris
  d.symbiosisLevel = symNext(S, p);
  d.free = symFree(S, p);
  d.pick = null;
  const names = d.trees.map((t) => t.name.toUpperCase());
  d.symbioses = S.SYMBIOSES.map((sy) => {
    const own = names.indexOf(String(p[sy.own] ?? "").trim().toUpperCase());
    return {
      name: String(p[sy.name] ?? "").trim(),
      rank: num(p[sy.rank]),
      branch: String(p[sy.branch] ?? "").trim(),
      skill: p[sy.skill] ?? "",
      text: toText(p[sy.power ?? sy.concept]),
      own: own >= 0 && names[own] ? own : null,
    };
  });
  d.was = structuredClone(d.symbioses); // ce qui est déjà écrit n'est pas redemandé
  return d;
}
// Emplacements proposés : les Symbioses existantes, puis le premier libre
export function symbiosisChoices(d) {
  const used = d.was.map((s, i) => i).filter((i) => d.was[i].name || d.was[i].rank);
  const free = d.was.findIndex((s) => !s.name && !s.rank);
  return { used, free: free < 0 ? null : free };
}
// Compétence augmentée par ce point : au rang 1, ou quand le lien manquant d'une Symbiose est enfin renseigné
export function symbiosisBonus(S, d) {
  if (d.pick == null || S.SYMBIOSIS_SKILL_RANK == null) return null;
  const was = d.was[d.pick];
  const now = d.symbioses[d.pick];
  return now.skill && was.rank + 1 >= S.SYMBIOSIS_SKILL_RANK && (was.rank < S.SYMBIOSIS_SKILL_RANK || !was.skill) ? now.skill : null;
}
export function symbiosisSkillsAfter(S, d) {
  const k = symbiosisBonus(S, d);
  return k ? { ...d.skills, [k]: (d.skills[k] ?? 0) + 1 } : d.skills;
}
// Branches où le bonus débloque un pouvoir encore vide
export function symbiosisUnlocks(S, d, before) {
  const k = symbiosisBonus(S, d);
  if (!k) return [];
  const after = symbiosisSkillsAfter(S, d);
  return d.trees.map((t, i) => i).filter((i) => {
    const t = d.trees[i];
    const from = S.creationTreeCount(t, d.skills, i);
    return t.skill === k && before.trees[i].powers.slice(from, S.creationTreeCount(t, after, i)).some((x) => !x.trim());
  });
}
export function symbiosisSteps(S, d, before) {
  const steps = [{ type: "sympick", label: `Symbiose ${d.symbiosisLevel}` }];
  if (d.pick != null) {
    const was = d.was[d.pick];
    const link = S.SYMBIOSIS_SKILL_RANK != null && (!was.branch || !was.skill);
    if (!was.name || link) steps.push({ type: "symlink", label: "Le lien" });
    if (was.rank + 1 >= S.SYMBIOSIS_POWER_RANK) steps.push({ type: "symfusion", label: S.SYMBIOSIS_SKILL_RANK != null ? "La fusion" : "Le pouvoir" });
    if (symbiosisUnlocks(S, d, before).length) steps.push({ type: "sympowers", label: "Nouveau pouvoir" });
  }
  steps.push({ type: "symrecap", label: "Récapitulatif" });
  return steps;
}
export function symbiosisErrors(S, d, step) {
  if (d.pick == null) return ["Choisis la Symbiose qui grandit."];
  const s = d.symbioses[d.pick];
  const was = d.was[d.pick];
  const e = [];
  if (step.type === "symlink") {
    if (!s.name.trim()) e.push("Avec qui entres-tu en Symbiose ?");
    if (S.SYMBIOSIS_SKILL_RANK != null && was.rank < S.SYMBIOSIS_SKILL_RANK) {
      if (!s.branch.trim()) e.push("À quelle Branche te lies-tu ?");
      if (!s.skill) e.push("Choisis la compétence liée à cette Branche.");
    }
    const k = symbiosisBonus(S, d);
    if (k && (d.skills[k] ?? 0) >= S.SKILL_MAX) e.push(`${S.skillLabel(k)} est déjà à ${S.SKILL_MAX}, le maximum.`);
  } else if (step.type === "symfusion") {
    if (S.SYMBIOSIS_SKILL_RANK != null && s.own == null) e.push(`Choisis ta ${S.TERMS.tree} qui fusionne.`);
    if (!s.text.trim()) e.push(S.SYMBIOSIS_SKILL_RANK != null ? "Décris le concept fusionné." : "Décris le pouvoir de Symbiose.");
  }
  return e;
}
export function symbiosisSummary(S, d) {
  if (d.pick == null) return [];
  const s = d.symbioses[d.pick];
  const rank = d.was[d.pick].rank + 1;
  const lines = [`${s.name.trim() || "?"} : rang ${rank}`];
  const k = symbiosisBonus(S, d);
  if (k) lines.push(`+1 en ${S.skillLabel(k)}`, ...passiveLines(S, k, (d.skills[k] ?? 0) + 1));
  if (rank >= S.SYMBIOSIS_POWER_RANK && S.SYMBIOSIS_SKILL_RANK != null && s.own != null)
    lines.push(`Fusion de ${d.trees[s.own].name.trim().toUpperCase()}${s.branch.trim() ? ` et ${s.branch.trim().toUpperCase()}` : ""}`);
  return lines;
}
export function applySymbiosis(S, sheet, d, before) {
  const p = sheet.props;
  const slot = S.SYMBIOSES[d.pick];
  const s = d.symbioses[d.pick];
  const was = d.was[d.pick];
  const rank = was.rank + 1;
  const lines = symbiosisSummary(S, d);
  const k = symbiosisBonus(S, d);
  p[S.SYMBIOSIS_LEVEL] = String(d.symbiosisLevel);
  p[slot.rank] = String(rank);
  if (s.name.trim() !== was.name) p[slot.name] = s.name.trim();
  if (slot.branch && s.branch.trim() !== was.branch) p[slot.branch] = s.branch.trim().toUpperCase();
  if (slot.skill && s.skill !== was.skill) p[slot.skill] = s.skill;
  if (rank >= S.SYMBIOSIS_POWER_RANK) {
    if (s.text.trim() !== was.text.trim()) p[slot.power ?? slot.concept] = textToHtml(s.text.trim());
    if (slot.own && s.own != null) p[slot.own] = d.trees[s.own].name.trim().toUpperCase();
  }
  if (k) p[k] = String(num(p[k]) + 1);
  applyTrees(S, p, d, before);
  addJournal(sheet, `Symbiose ${d.symbiosisLevel}. ${lines.join(". ")}.`, "level");
  return lines;
}

// --- Journal ----------------------------------------------------------------
export function addJournal(sheet, text, kind = "note") {
  const entry = { id: newId(), t: Date.now(), kind, text: text.trim() };
  sheet.journal = [entry, ...(sheet.journal ?? [])];
  return entry;
}

// --- Passifs à usage limité : « (1/séance) », « (2/scène) »… dans leur effet ------
export function passiveLimit(effect) {
  const m = /(\d+)\/(scène|séance|arc)\)/.exec(effect ?? "");
  return m ? { max: Number(m[1]), per: m[2] } : null;
}
export const PERIODS = { scène: "scène", séance: "séance", arc: "arc" }; // de la plus courte à la plus longue
// Effet sans la limite quand elle est seule entre parenthèses (elle est affichée par les pastilles)
export const passiveText = (effect) => String(effect ?? "").replace(/ \(\d+\/(scène|séance|arc)\)$/, "");
export const limitedPassives = (S, props) =>
  (S.unlockedPassives?.(props) ?? []).map((ps) => ({ ...ps, limit: passiveLimit(ps.effect) })).filter((ps) => ps.limit);

// Recharge les passifs limités par cette période ou une plus courte. Les utilisations de pouvoirs ne sont
// pas concernées : leur recharge suivra une autre règle, à venir.
export function resetUses(S, sheet, period) {
  const order = Object.keys(PERIODS);
  for (const key of Object.keys(sheet.uses ?? {})) {
    const per = passiveLimit(S.passive(sheet.props, key).effect)?.per;
    if (!per || order.indexOf(per) <= order.indexOf(period)) delete sheet.uses[key];
  }
}

// --- Sauvegarde complète du coffre -------------------------------------------
export const BACKUP_FORMAT = "ficherpg-backup";
export const buildBackup = ({ sheets, foundry, pinned, recent }) => ({
  format: BACKUP_FORMAT,
  version: 1,
  exportedAt: new Date().toISOString(),
  sheets,
  foundry,
  pinned,
  recent,
});

// Relit une sauvegarde : chaque fiche passe par les mêmes contrôles qu'un import
export function parseBackup(data) {
  if (data?.format !== BACKUP_FORMAT || !Array.isArray(data.sheets)) throw new Error("Ce fichier n'est pas une sauvegarde du coffre.");
  const ids = new Map(); // ancien identifiant → identifiant conservé
  const sheets = [];
  let skipped = 0;
  for (const raw of data.sheets) {
    try {
      const { sheet } = I.importAny(JSON.stringify({ format: APP_FORMAT, sheet: raw }));
      if (sheets.some((s) => s.id === sheet.id)) sheet.id = newId();
      sheet.name = String(sheet.name ?? "Sans nom");
      if (typeof sheet.folder === "string" && sheet.folder.trim()) sheet.folder = sheet.folder.trim().slice(0, 40);
      else delete sheet.folder;
      ids.set(raw.id, sheet.id);
      sheets.push(sheet);
    } catch {
      skipped++;
    }
  }
  if (data.sheets.length && !sheets.length) throw new Error("Aucune fiche lisible dans cette sauvegarde.");
  const foundry = {};
  for (const [id, actor] of Object.entries(data.foundry ?? {})) if (ids.has(id) && actor?.system?.props) foundry[ids.get(id)] = actor;
  const list = (v) => (Array.isArray(v) ? v.filter((id) => ids.has(id)).map((id) => ids.get(id)) : []);
  const date = new Date(data.exportedAt);
  return { sheets, foundry, pinned: list(data.pinned), recent: list(data.recent), skipped, date: Number.isNaN(date.getTime()) ? null : date };
}

// --- Liens de Symbiose entre personnages ---------------------------------------
const norm = (x) => String(x ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

// nodes : { id, name, sheet | null (personnage absent du coffre) } ; edges : { from, to, rank, branch, skill, own }
export function symbiosisGraph(sheets) {
  const nodes = sheets.map((s) => ({ id: s.id, name: s.name, sheet: s }));
  const edges = [];
  const only = (list) => (list.length === 1 ? list[0] : null);
  const first = (x) => norm(x).split(/\s+/)[0];
  for (const s of sheets) {
    const S = I.systemOf(s);
    for (const sy of S.SYMBIOSES ?? []) {
      const name = String(s.props[sy.name] ?? "").trim();
      const branch = String(s.props[sy.branch] ?? "").trim();
      if (!name) continue;
      const others = sheets.filter((x) => x !== s);
      // Par nom exact, sinon par prénom, sinon par la Branche liée, si une seule fiche correspond
      const hit =
        only(others.filter((x) => norm(x.name) === norm(name))) ??
        only(others.filter((x) => first(x.name) === first(name))) ??
        (branch ? only(others.filter((x) => (I.systemOf(x).POWERS ?? []).some((tr) => norm(x.props[tr.title]) === norm(branch)))) : null);
      const id = hit?.id ?? `?${norm(name)}`;
      if (!nodes.some((n) => n.id === id)) nodes.push({ id, name, sheet: null });
      edges.push({ from: s.id, to: id, rank: num(s.props[sy.rank]), branch, skill: s.props[sy.skill] ?? "", own: s.props[sy.own] ?? "" });
    }
  }
  return { nodes, edges };
}

// --- Couleurs --------------------------------------------------------------------
const CARD = [0x22, 0x1f, 0x27]; // fond des cartes (--card)
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
function toHsl([r, g, b]) {
  [r, g, b] = [r / 255, g / 255, b / 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const l = max - d / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function fromHsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}
const luminance = (c) => c.map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

// Couleur choisie → teinte d'accent toujours lisible sur les cartes sombres
export function accentFrom(color) {
  const [h, s] = toHsl(rgb(color));
  const sat = Math.min(s, 0.62);
  let l = 0.5;
  while (l < 0.9 && contrast(fromHsl(h, sat, l), CARD) < 6) l += 0.02;
  return hex(fromHsl(h, sat, l));
}
export const accentContrast = (color) => contrast(rgb(color), CARD);

// Teinte dominante d'une image (pixels RGBA) ; null si elle est grise ou vide
export function dominantColor(data) {
  const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const c = [data[i], data[i + 1], data[i + 2]];
    const [h, s, l] = toHsl(c);
    if (s < 0.15 || l < 0.12 || l > 0.92) continue;
    const w = s * (1 - Math.abs(2 * l - 1));
    const bin = bins[Math.floor(h / 15) % 24];
    bin[0] += w;
    c.forEach((x, j) => (bin[j + 1] += x * w));
  }
  const best = bins.reduce((a, x) => (x[0] > a[0] ? x : a));
  return best[0] ? hex(best.slice(1).map((x) => x / best[0])) : null;
}

