// Assistant IA de création : suggestions de Branches d'Anthèse, pouvoirs, Biologies et apparence,
// cadrées par le contexte d'Anthèse (ai-context.js). Appel direct à l'API Claude depuis le navigateur
// avec la clé du MJ, stockée seulement sur son téléphone.
//
// buildRequest / parseReply sont purs (testés sans réseau dans test-model.js) ; ask() charge le SDK
// officiel d'Anthropic à la demande (vendor/anthropic-sdk.mjs) et envoie la requête.

import { UNIVERSE, BRANCH_RULES, EXAMPLES, STYLE } from "./ai-context.js";

export const MODEL = "claude-opus-5-6";
export const KEY_STORAGE = "ficherpg.ai.key";

export const SYSTEM = `Tu es l'assistant de création de personnages du jeu de rôle Anthèse. Tu aides un joueur et son MJ à créer leurs Branches d'Anthèse, leurs pouvoirs, leurs Biologies et leur apparence.

<univers>
${UNIVERSE}
</univers>

<regles>
${BRANCH_RULES}
</regles>

<exemples>
${EXAMPLES}
</exemples>

<style>
${STYLE}
</style>

Tes propositions sont des idées que le joueur choisit puis adapte : rends-les distinctes les unes des autres, cohérentes avec le personnage décrit et avec ses Branches et Biologies déjà existantes. Ne reprends pas les exemples tels quels.`;

// --- Description du personnage en cours de création -------------------------
const clean = (s) => String(s ?? "").trim();

export function describe(S, d, b) {
  const skills = S.creationSkills(d, b);
  const skillList = S.SKILLS.map((s) => `${s.label} ${skills[s.key] ?? 0}`).join(", ");
  const lines = [
    `Personnage : ${clean(d.name) || "(sans nom)"}`,
    clean(d.concept) && `Concept : ${clean(d.concept)}`,
    clean(d.appearance) && `Apparence actuelle : ${clean(d.appearance)}`,
    `${S.TERMS.level} ${b + 1} sur ${d.branches.length}`,
    `Compétences : ${skillList}`,
  ];
  const syms = (d.symbioses ?? []).filter((sy) => clean(sy.name) || clean(sy.branch));
  if (syms.length)
    lines.push("Symbioses : " + syms.map((sy) => `${clean(sy.name) || "?"} (rang ${sy.rank}${clean(sy.branch) ? `, liée à la Branche ${clean(sy.branch).toUpperCase()}` : ""}${sy.skill ? `, ${S.skillLabel(sy.skill)}` : ""})`).join(" ; "));
  const evolved = S.evolvedTrees(d, b);
  d.trees.slice(0, S.treesAt(b)).forEach((t, i) => {
    if (!clean(t.name) && !t.powers.some(clean)) return;
    const n = S.creationTreeCount(t, skills, i);
    lines.push(`${S.TERMS.tree} ${i + 1} : ${clean(t.name).toUpperCase() || "(sans nom)"}${t.skill ? ` — compétence liée ${S.skillLabel(t.skill)}` : ""} — ${n} pouvoir(s) débloqué(s)`);
    t.powers.forEach((p, j) => clean(p) && lines.push(`  Pouvoir ${j + 1} : ${clean(p)}`));
    if (clean(t.bio)) lines.push(`  Biologie : ${clean(t.bio)}`);
    if (evolved.has(i) && clean(t.bio2)) lines.push(`  Seconde Biologie : ${clean(t.bio2)}`);
  });
  return lines.filter(Boolean).join("\n");
}

// --- Demandes ----------------------------------------------------------------
const str = { type: "string" };
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const list = (items) => ({ type: "array", items });

// ctx = { S, d, b, i } : modèle, création en cours, Nœud (index), Branche d'Anthèse visée (index)
export const KINDS = {
  // Branche d'Anthèse complète : nom, concept, compétence liée, Biologie, pouvoirs
  branch({ S, d, b, i }) {
    const tr = S.POWERS[i];
    const bio = !!tr.biology;
    const item = { name: str, concept: str, skill: { type: "string", enum: S.SKILLS.map((s) => s.key) } };
    if (bio) item.biology = str;
    item.powers = list(str);
    return {
      schema: obj({ proposals: list(obj(item)) }),
      prompt: `${describe(S, d, b)}

Propose 3 idées de ${S.TERMS.tree} ${i + 1} pour ce personnage, très différentes entre elles. Pour chacune : un nom court en majuscules (son concept), le concept en une phrase, la compétence liée (clé parmi : ${S.SKILLS.map((s) => `${s.key} = ${s.label}`).join(", ")} ; de préférence une compétence où le personnage a des points)${bio ? ", sa Biologie en une phrase" : ""} et ${tr.texts.length} pouvoirs, du plus simple au plus fort, une phrase chacun.`,
    };
  },
  // Idées de pouvoirs pour une Branche d'Anthèse existante
  powers({ S, d, b, i }) {
    const t = d.trees[i];
    return {
      schema: obj({ powers: list(str) }),
      prompt: `${describe(S, d, b)}

Propose 5 idées de nouveaux pouvoirs pour ${S.TERMS.theTree} ${i + 1} (${clean(t.name).toUpperCase() || "sans nom"}), qui restent dans son concept, ne répètent pas ses pouvoirs existants${t.bio ? " et s'appuient si possible sur sa Biologie" : ""}. Une phrase chacun, un pouvoir = une seule chose.`,
    };
  },
  // Seconde Biologie d'une Branche qui évolue (Nœuds 4 à 6), avec ce qui a mené à l'évolution
  bio2({ S, d, b, i }) {
    return {
      schema: obj({ proposals: list(obj({ biology: str, trigger: str })) }),
      prompt: `${describe(S, d, b)}

${S.TERMS.theTree} ${i + 1} (${clean(d.trees[i].name).toUpperCase() || "sans nom"}) évolue à ce ${S.TERMS.level}. Propose 3 idées de seconde Biologie, du même acabit que sa première Biologie et cohérentes avec les autres transformations du personnage. Pour chacune : la transformation en une phrase (biology), et en une phrase ce qui a pu mener à cette évolution dans la vie du personnage (trigger).`,
    };
  },
  // Reformulation des pouvoirs écrits par le joueur : effets simples, clairs, efficaces
  rephrase({ S, d, b, i }) {
    const t = d.trees[i];
    const written = t.powers.map((p, j) => [j, clean(p)]).filter(([, p]) => p);
    return {
      schema: obj({ items: list(obj({ index: { type: "integer" }, text: str })) }),
      prompt: `${describe(S, d, b)}

Reformule chaque pouvoir de ${S.TERMS.theTree} ${i + 1} en un effet simple, clair et efficace : une phrase, une seule chose, sans règle chiffrée, en gardant l'idée du joueur. Pouvoirs à reformuler (index : texte) :
${written.map(([j, p]) => `${j} : ${p}`).join("\n")}
Renvoie un élément par pouvoir, avec son index.`,
    };
  },
  // Apparence d'ensemble qui fasse sens avec toutes les Biologies
  look({ S, d, b }) {
    return {
      schema: obj({ proposals: list(str) }),
      prompt: `${describe(S, d, b)}

Propose 3 descriptions de l'apparence de ce personnage (3 à 4 phrases chacune) qui intègrent toutes ses Biologies de façon cohérente, comme un corps qui a réellement évolué ainsi.`,
    };
  },
};

export function buildRequest(kind, ctx) {
  const spec = KINDS[kind](ctx);
  return {
    model: MODEL,
    max_tokens: 16000,
    // En cas de refus par les filtres de sécurité, l'API relance d'elle-même sur un autre modèle
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: spec.schema } },
    system: SYSTEM,
    messages: [{ role: "user", content: spec.prompt }],
  };
}

// Réponse de l'API → données validées (on ne garde que des chaînes, sans HTML interprété)
export function parseReply(kind, res) {
  if (res.stop_reason === "refusal") throw new Error("L'IA a refusé cette demande. Reformule le concept ou réessaie.");
  if (res.stop_reason === "max_tokens") throw new Error("Réponse trop longue, coupée. Réessaie.");
  if (res.stop_reason !== "end_turn") throw new Error("Réponse inutilisable (" + res.stop_reason + "). Réessaie.");
  const text = res.content.filter((x) => x.type === "text").map((x) => x.text).join("");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Réponse illisible. Réessaie.");
  }
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  const arr = (v) => (Array.isArray(v) ? v : []);
  switch (kind) {
    case "branch":
      return arr(data.proposals).map((p) => ({ name: s(p.name), concept: s(p.concept), skill: s(p.skill), biology: s(p.biology), powers: arr(p.powers).map(s).filter(Boolean) })).filter((p) => p.name);
    case "powers":
      return arr(data.powers).map(s).filter(Boolean);
    case "bio2":
      return arr(data.proposals).map((p) => ({ biology: s(p.biology), trigger: s(p.trigger) })).filter((p) => p.biology);
    case "rephrase":
      return arr(data.items).filter((x) => Number.isInteger(x.index) && s(x.text)).map((x) => ({ index: x.index, text: s(x.text) }));
    case "look":
      return arr(data.proposals).map(s).filter(Boolean);
  }
  return [];
}

// Message d'erreur lisible, d'après les classes d'erreur du SDK
function errorMessage(e, A) {
  if (e instanceof A.AuthenticationError) return "Clé API refusée : vérifie-la dans « ✨ Assistant IA ».";
  if (e instanceof A.PermissionDeniedError) return "Cette clé API n'a pas accès à ce modèle.";
  if (e instanceof A.RateLimitError) return "Trop de demandes d'affilée : réessaie dans une minute.";
  if (e instanceof A.BadRequestError) return "Demande refusée par l'API : " + e.message;
  if (e instanceof A.APIConnectionError) return "Pas de connexion à l'API Claude (internet ?).";
  if (e instanceof A.APIError) return `Erreur de l'API Claude (${e.status ?? "?"}). Réessaie plus tard.`;
  return e?.message || String(e);
}

let sdk = null;
export async function ask(key, kind, ctx) {
  sdk ??= import("./vendor/anthropic-sdk.mjs");
  const { default: Anthropic } = await sdk;
  // La clé ne quitte le téléphone que vers l'API d'Anthropic
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  let res;
  try {
    res = await client.beta.messages.create(buildRequest(kind, ctx));
  } catch (e) {
    throw new Error(errorMessage(e, Anthropic));
  }
  return parseReply(kind, res);
}
