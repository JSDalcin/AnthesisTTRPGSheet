// Lien app ⇄ Foundry : tout ce que les deux côtés doivent comprendre de la même façon.
// Module pur, sans DOM : chargé par l'app ET par le module Foundry (copié par tools/build-module.mjs),
// testé avec Node. Voir docs/foundry.md.

import { num, clamp, textToHtml, isBlankHtml, foundryId, newId, cleanExtras, EXTRA_KEYS, FOUNDRY_FLAG } from "./model.js";

// --- Protocole (postMessage entre la fenêtre de Foundry et celle de l'app) -------------------
// Foundry → app : hello { world, actors, folders, open?: { id?, view? }, can?, share? }, share { gm, config | map } (carte partagée), actor { actor, folder, token? }, open { id?, view? },
//                 gone { id }, ack { id, error?, asked? }, flush, pong, vault { actors, can, asked, gm } (coffre à synchroniser)
// app → Foundry : ready { ids }, patch { id, patch }, create { id, sheet }, roll { id, roll }, flushed, close, ping,
//                 share { config } (choix du MJ pour la carte partagée), sync (ouvrir l'app hors ligne), follow { ids } (personnages retenus après « vault »)
// combat { round, members: [{ id, initiative, defeated, current }], others } : combat affiché (app intégrée) ; un jeton non lié est un « actor » avec token: true
// view : "chronicle" (chronique du personnage id), "combat" (état des personnages en combat), "level" ou "symbiosis" (montée guidée du personnage id), ou "group" (vue de groupe)
export const LINK = "ficherpg-link";
export const LINK_VERSION = 1;
export const message = (type, data = {}) => ({ link: LINK, v: LINK_VERSION, type, ...data });
export const isMessage = (d) => !!d && typeof d === "object" && d.link === LINK && d.v === LINK_VERSION && typeof d.type === "string";

// --- Champs échangés ------------------------------------------------------------------------
// Type de chaque champ du modèle S. Tout ce qui n'est pas listé ici n'est jamais écrit dans Foundry.
export function fieldTypes(S) {
  if (S.FIELDS) return S.FIELDS; // nef : champs déclarés par le modèle
  const f = {};
  const put = (key, type, max) => key && (f[key] = { type, max });
  for (const s of S.SKILLS) put(s.key, "int", S.SKILL_MAX);
  for (const k of [...S.ENDURANCE.keys, ...(S.ASSISTANCE?.keys ?? [])]) put(k, "bool");
  for (const w of S.WOUNDS) put(w.key, "text");
  for (const l of S.LEVELS) put(l.key, "int", l.max);
  for (const k of S.BRANCH_SLOTS ?? []) put(k, "text");
  for (const sy of S.SYMBIOSES) {
    for (const k of [sy.name, sy.branch, sy.own]) put(k, "text");
    put(sy.rank, "int", S.SYMBIOSIS_RANK_MAX);
    put(sy.skill, "skill");
    for (const k of [sy.power, sy.concept]) put(k, "html");
  }
  if (S.LEARNING) {
    put(S.LEARNING.skill, "skill");
    put(S.LEARNING.xp, "int", (S.SKILL_MAX + 1) * S.LEARNING.factor);
  }
  for (const tr of S.POWERS) {
    put(tr.title, "text");
    put(tr.skill, "skill");
    put(tr.uses, "int", S.SKILL_MAX);
    for (const k of [...tr.texts, ...(tr.biology ?? [])]) put(k, "html");
    put(tr.evolved, "bool");
  }
  for (const k of Object.values(S.TEXTS)) put(k, "html");
  return f;
}

// CSB calcule les formules ${…}$ et %{…}% et insère certains textes tels quels dans la page :
// un texte venu d'une fiche ne doit contenir ni formule ni balise.
const noFormula = (t) => t.replace(/([$%])(?=\{)/g, "$1\u200b");
export const plainText = (v) => noFormula(String(v ?? "").replace(/[<>]/g, "")).slice(0, 2000);

const simple = (t, v) =>
  t.type === "int" ? String(clamp(num(v), t.min ?? 0, t.max))
    : t.type === "bool" ? v === true || v === "true"
    : t.type === "choice" ? (t.options.includes(v) ? v : t.options[0])
    : plainText(v);

// Valeurs reçues → seulement les champs connus, au bon format. cleanHtml : nettoyage des textes riches.
export function cleanProps(S, props, cleanHtml) {
  const types = fieldTypes(S);
  const skills = new Set(S.SKILLS.map((s) => s.key));
  const out = {};
  for (const [k, v] of Object.entries(props ?? {})) {
    const t = Object.hasOwn(types, k) ? types[k] : null;
    if (!t || v === undefined) continue;
    if (t.type === "skill") out[k] = skills.has(v) ? v : "";
    else if (t.type === "html") out[k] = noFormula(cleanHtml(String(v ?? "")).slice(0, 100_000));
    else if (t.type === "lines") out[k] = (Array.isArray(v) ? v : []).slice(0, t.max).map(plainText);
    else if (t.type === "rows")
      out[k] = (Array.isArray(v) ? v : []).filter((r) => r && typeof r === "object").slice(0, 60)
        .map((r) => Object.fromEntries(Object.entries(t.columns).map(([c, ct]) => [c, simple(ct, r[c])])));
    else out[k] = simple(t, v);
  }
  return out;
}

// --- Différences et fusion ------------------------------------------------------------------
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const VOID = { uses: {}, art: {}, journal: [] };
const extra = (sheet, k) => sheet[k] ?? VOID[k] ?? null;

// État d'une fiche utile au lien (copie indépendante)
export const snapshot = (s) =>
  structuredClone({ name: s.name, props: s.props, items: s.items ?? [], portrait: s.portrait ?? null, ...Object.fromEntries(EXTRA_KEYS.map((k) => [k, extra(s, k)])) });

// Ce qui a changé entre deux états ; null si rien
export function diff(S, before, after) {
  const types = fieldTypes(S);
  const patch = {};
  const props = {};
  for (const k of Object.keys(types)) if (after.props[k] !== undefined && !same(before.props[k], after.props[k])) props[k] = after.props[k];
  if (Object.keys(props).length) patch.props = props;
  for (const k of ["name", "items", "portrait", ...EXTRA_KEYS]) if (!same(extra(before, k), extra(after, k))) patch[k] = extra(after, k);
  return Object.keys(patch).length ? structuredClone(patch) : null;
}

// Reprend sur la fiche `remote` les changements locaux (base → local) : chaque champ modifié d'un seul
// côté est gardé ; modifié des deux côtés, c'est la valeur locale (la plus récente pour son auteur).
export function merge(S, base, local, remote) {
  const out = structuredClone(remote);
  const d = diff(S, base, local);
  if (!d) return out;
  Object.assign(out.props, d.props);
  for (const k of ["name", "portrait", "color", "colorAuto"]) if (k in d) out[k] = d[k];
  for (const k of ["uses", "art"]) if (k in d) {
    out[k] = { ...out[k] };
    for (const id of new Set([...Object.keys(extra(base, k)), ...Object.keys(d[k])]))
      if (!same(extra(base, k)[id], d[k][id])) d[k][id] === undefined ? delete out[k][id] : (out[k][id] = d[k][id]);
  }
  const list = (k) => {
    const before = new Map(extra(base, k).map((x) => [x.id, x]));
    const mine = new Map(d[k].map((x) => [x.id, x]));
    const theirs = (out[k] ?? [])
      .filter((x) => !before.has(x.id) || mine.has(x.id))
      .map((x) => (mine.has(x.id) && !same(mine.get(x.id), before.get(x.id)) ? mine.get(x.id) : x));
    const known = new Set(theirs.map((x) => x.id));
    const added = d[k].filter((x) => !before.has(x.id) && !known.has(x.id));
    return k === "journal" ? [...added, ...theirs].sort((a, b) => b.t - a.t) : [...theirs, ...added];
  };
  if ("items" in d) out.items = list("items");
  if ("journal" in d) out.journal = list("journal");
  return out;
}

// Nom lisible d'un champ, pour expliquer un conflit
const COMMON_LABELS = { name: "Nom", portrait: "Portrait", color: "Couleur", colorAuto: "Couleur", items: "Inventaire", journal: "Journal", art: "Illustrations", uses: "Passifs utilisés" };
export function fieldLabel(S, k) {
  if (S.FIELDS) return S.FIELDS[k]?.label ?? COMMON_LABELS[k] ?? "Autres";
  const has = (o) => Object.values(o).flat().includes(k);
  const skill = S.SKILLS.find((s) => s.key === k);
  if (skill) return skill.label;
  const level = S.LEVELS.find((l) => l.key === k);
  if (level) return level.label;
  const wound = S.WOUNDS.find((w) => w.key === k);
  if (wound) return `Plaie ${wound.label.toLowerCase()}`;
  const tree = S.POWERS.findIndex(has);
  if (tree >= 0) return `${S.TERMS.tree} ${tree + 1}`;
  const sym = S.SYMBIOSES.findIndex(has);
  if (sym >= 0) return `Symbiose ${sym + 1}`;
  if (has(S.ENDURANCE)) return "Endurance";
  if (has(S.TEXTS)) return "Textes";
  return COMMON_LABELS[k] ?? "Autres";
}

// Champs changés des deux côtés avec des valeurs différentes (les listes, elles, se fusionnent élément par élément)
export function conflicts(S, base, local, remote) {
  const a = diff(S, base, local) ?? {};
  const b = diff(S, base, remote) ?? {};
  const keys = Object.keys(a.props ?? {}).filter((k) => b.props && k in b.props && !same(a.props[k], b.props[k]));
  for (const k of ["name", "portrait", "color"]) if (k in a && k in b && !same(a[k], b[k])) keys.push(k);
  return keys;
}

// --- Synchroniser deux coffres ---------------------------------------------------------------
// Ce qu'il y a à faire, sans rien modifier. remotes : [{ actorId, sheet }] ; baseOf(id de fiche) → dernier état commun ou null.
// Une ligne par fiche : { kind, actorId, id, name, on, … }
// - same     : rien à faire
// - add      : n'existe que dans Foundry
// - update   : changée d'un côté ou des deux, sans conflit (from : "foundry" | "app" | "both")
// - conflict : les mêmes champs ont changé des deux côtés (fields), ou jamais liée ; choice : "foundry" | "app" | "skip"
// - replace  : la fiche de l'app suit un autre modèle que le personnage (V1 devenue V2)
// - offer    : n'existe que dans l'app, à proposer à Foundry (asked : déjà demandée, gone : a déjà été liée)
export function syncPlan(sheets, remotes, baseOf, systemOf, { gm = false, asked = [] } = {}) {
  const rows = remotes.map(({ actorId, sheet: remote }) => {
    const S = systemOf(remote);
    const row = { actorId, name: remote.name, system: S.short };
    const twins = sheets.filter((s) => s.sourceId === actorId);
    const local = twins.find((s) => s.system === remote.system);
    if (!local) {
      if (!twins.length) return { ...row, kind: "add", id: null, on: !gm };
      const old = systemOf(twins[0]);
      return { ...row, kind: "replace", id: twins[0].id, old: old.short, on: S.short > old.short };
    }
    row.id = local.id;
    const mine = snapshot(local);
    const theirs = snapshot(remote);
    const d = diff(S, mine, theirs);
    if (!d) return { ...row, kind: "same", on: true };
    const base = baseOf(local.id);
    const fields = base ? conflicts(S, base, mine, theirs) : [...Object.keys(d.props ?? {}), ...Object.keys(d).filter((k) => k !== "props")];
    if (fields.length) return { ...row, kind: "conflict", linked: !!base, fields: [...new Set(fields.map((k) => fieldLabel(S, k)))], choice: "skip" };
    const a = diff(S, base, mine);
    const b = diff(S, base, theirs);
    return { ...row, kind: "update", from: a && b ? "both" : a ? "app" : "foundry", on: true };
  });
  const there = new Set(remotes.map((r) => r.actorId));
  for (const s of sheets) {
    const S = systemOf(s);
    if (s.sourceId && there.has(s.sourceId)) continue;
    const known = asked.includes(s.sourceId);
    const gone = !known && !!baseOf(s.id);
    // Une V1 du coffre est en général une ancienne fiche : proposée, mais pas cochée
    rows.push({ kind: "offer", actorId: null, id: s.id, name: s.name, system: S.short, asked: known, gone, on: !known && !gone && S.short !== "V1" });
  }
  return rows;
}

// --- Acteur Foundry ⇄ app -------------------------------------------------------------------
// Inventaire complet : les objets de Foundry, puis ceux qui n'existent que dans l'app.
export function actorForApp(S, actor, portrait = null) {
  const a = structuredClone(actor);
  const flag = { ...a.flags?.[FOUNDRY_FLAG] };
  const real = S.itemsFromActor(a, a.system.props);
  const ids = new Set(real.map((i) => i.id));
  flag.items = [...real, ...(Array.isArray(flag.items) ? flag.items : []).filter((i) => i?.id && !ids.has(i.id))];
  if (!flag.portrait && portrait) flag.portrait = portrait;
  a.flags = { ...a.flags, [FOUNDRY_FLAG]: flag };
  return a;
}

const cleanItem = (i, cleanHtml) => ({
  id: String(i.id).slice(0, 40),
  name: plainText(i.name).slice(0, 200) || "Objet",
  category: plainText(i.category),
  value: plainText(i.value),
  description: noFormula(cleanHtml(String(i.description ?? "")).slice(0, 20_000)),
});

// Changements à appliquer à un acteur : { update, items } (items = objets Foundry existants à modifier).
// Les objets supprimés dans l'app ne sont jamais supprimés de Foundry : ils reviennent à la synchronisation suivante.
export function actorChanges(S, actor, patch, cleanHtml) {
  const update = {};
  const flag = {};
  const old = actor.flags?.[FOUNDRY_FLAG] ?? {};
  if (typeof patch.name === "string" && patch.name.trim()) update.name = plainText(patch.name).slice(0, 200);
  const props = cleanProps(S, patch.props, cleanHtml);
  if (Object.keys(props).length) update.system = { props: S.propsToActor?.(props) ?? props };

  const items = [];
  if (Array.isArray(patch.items)) {
    const real = new Map(S.itemsFromActor(actor, actor.system.props).map((i) => [i.id, i]));
    const received = patch.items.filter((i) => i && typeof i === "object" && i.id).map((i) => cleanItem(i, cleanHtml));
    const { category, value, description } = S.INVENTORY.fields ?? {};
    for (const it of received) {
      const cur = real.get(it.id);
      if (cur && !same(cleanItem(cur, cleanHtml), it))
        items.push({ _id: it.id, name: it.name, system: { props: { [category]: it.category, [value]: it.value, [description]: it.description } } });
    }
    flag.items = received.filter((i) => !real.has(i.id));
  }

  const ex = cleanExtras({ portrait: undefined, ...patch });
  if ("color" in patch || "colorAuto" in patch) Object.assign(flag, { color: ex.color ?? old.color ?? null, colorAuto: patch.colorAuto === true });
  if (patch.color === null) flag.color = null;
  if ("journal" in patch) flag.journal = ex.journal ?? [];
  // Foundry fusionne les objets : une clé absente resterait, on l'annule explicitement
  const replace = (k, empty) => k in patch && (flag[k] = { ...Object.fromEntries(Object.keys(old[k] ?? {}).map((x) => [x, empty])), ...ex[k] });
  replace("uses", 0);
  replace("art", null);
  if ("portrait" in patch) flag.portrait = patch.portrait;
  if (Object.keys(flag).length) update.flags = { [FOUNDRY_FLAG]: { version: 1, ...flag } };
  return { update, items };
}

// --- Stockage léger dans l'app --------------------------------------------------------------
// Modèles « slimStore » : la mise en page (≈ 100 Ko) vient du vierge, inutile de la garder par fiche.
export function slimActor(S, actor) {
  if (!S.slimStore || !actor?.system) return actor;
  const { header, body, ...system } = actor.system;
  return { ...actor, system };
}
// Acteur complet pour l'export : celui d'origine, ou le vierge du modèle pour une fiche née dans l'app
export function fullActor(S, actor, blank, sheet) {
  const base = actor ?? { ...blank, _id: sheet.sourceId };
  return base.system.body ? base : { ...base, system: { ...blank.system, ...base.system } };
}

// Pouvoirs déjà écrits mais encore cachés par les seuils du modèle : [{ tree, skill, level, needs }]
export const hiddenPowers = (S, p) =>
  S.POWERS.flatMap((tr, i) => {
    const level = num(p[p[tr.skill]]);
    const needs = tr.texts.map((k, n) => (isBlankHtml(p[k]) ? 0 : S.powerUnlock(tr, n))).filter((n) => n > level);
    return needs.length ? [{ tree: p[tr.title] || `${S.TERMS.tree} ${i + 1}`, skill: S.skillLabel(p[tr.skill]) || "compétence à choisir", level, needs }] : [];
  });
export const hiddenPowersText = (S, p) =>
  hiddenPowers(S, p).map((h) => `${h.tree} : ${h.needs.length} pouvoir(s) caché(s) jusqu'à ${h.skill} ${h.needs.join(" puis ")} (actuellement ${h.level})`);

// --- Conversion V1 → V2 ---------------------------------------------------------------------
// Nouvelle fiche V2 à partir d'une fiche V1 ; l'originale n'est pas modifiée. Ce qui n'existe plus
// en V2 (Branches choisies, 5e et 6e pouvoirs, Apprentissage) est recopié dans les notes de campagne.
export function convertToV2(sheet, V1, V2) {
  const a = sheet.props;
  const p = V2.generatedBlank().system.props;
  const types = fieldTypes(V2);
  for (const k of Object.keys(types)) if (a[k] !== undefined && typeof a[k] !== "object") p[k] = a[k];
  p[V2.BRANCH_LEVEL] = String(clamp(num(a[V1.BRANCH_LEVEL]), 0, V2.LEVELS.find((l) => l.key === V2.BRANCH_LEVEL).max));
  V2.SYMBIOSES.forEach((sy, i) => {
    const power = a[V1.SYMBIOSES[i].power];
    if (!isBlankHtml(power)) p[sy.concept] = power;
  });
  // Utilisations plafonnées comme dans les deux fiches
  for (const tr of V2.POWERS) p[tr.uses] = String(clamp(num(p[tr.uses]), 0, V2.powerUsesMax(p, tr)));

  const kept = [];
  const branches = V1.branchCounts((V1.BRANCH_SLOTS ?? []).slice(0, num(a[V1.BRANCH_LEVEL])).map((k) => a[k]));
  if (branches.length) kept.push(textToHtml(`Branches : ${branches.map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(", ")}.`));
  if (num(a[V1.BRANCH_LEVEL]) > num(p[V2.BRANCH_LEVEL])) kept.push(textToHtml(`Niveau de Branche : ${num(a[V1.BRANCH_LEVEL])}.`));
  V1.POWERS.forEach((tr, i) => {
    const more = tr.texts.slice(V2.POWERS[i].texts.length).map((k) => a[k]).filter((x) => !isBlankHtml(x));
    if (more.length) kept.push(textToHtml(`Autres pouvoirs de ${a[tr.title] || `l'Arbre ${i + 1}`} :`) + more.join(""));
  });
  if (V1.LEARNING && a[V1.LEARNING.skill]) kept.push(textToHtml(`Apprentissage : ${V1.skillLabel(a[V1.LEARNING.skill])}, ${num(a[V1.LEARNING.xp])} XP.`));
  for (const k of V2.PICTURES ?? []) if (a[k]) p[k] = a[k];
  const notes = V2.TEXTS.notes;
  if (kept.length) p[notes] = (p[notes] || "") + "<h3>Repris de la fiche V1</h3>" + kept.join("");

  const now = Date.now();
  return {
    ...structuredClone(sheet),
    id: newId(),
    sourceId: foundryId(),
    system: V2.id,
    template: V2.templateIds[0] ?? null,
    name: `${sheet.name} (V2)`,
    props: p,
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}
