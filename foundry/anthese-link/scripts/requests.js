// Un joueur sans droit de création propose un personnage au MJ.
// La demande est rangée sur l'utilisateur du joueur (flags) : elle attend le MJ s'il est absent,
// et Foundry garantit qui l'a faite (un joueur ne peut modifier que son propre utilisateur).
import { systemOf } from "../app/systems/index.js";
import { plainText } from "../app/foundry.js";
import { ID, createFromSheet } from "./actors.js";

const KEY = "requests";
const MAX = 800_000; // caractères, portrait compris
const esc = (s) => foundry.utils.escapeHTML(plainText(s).slice(0, 120));
const requestsOf = (user) => Object.entries(user.getFlag(ID, KEY) ?? {}).filter(([, v]) => typeof v === "string");
export const askedIds = () => requestsOf(game.user).map(([id]) => id);

export async function askCreation(sheet) {
  const id = String(sheet?.sourceId ?? "");
  if (!/^[A-Za-z0-9]{16}$/.test(id)) throw new Error("Cette fiche n'a pas d'identité valable.");
  const text = JSON.stringify(sheet);
  if (text.length > MAX) throw new Error("Fiche trop lourde pour être envoyée au MJ : retire des illustrations.");
  await game.user.setFlag(ID, KEY, { [id]: text });
}

// --- Côté MJ : une demande à la fois, seulement chez le MJ principal ---
const later = new Set();
let busy = false;
export async function reviewRequests({ again = false } = {}) {
  if (again) later.clear();
  if (busy || !game.users.activeGM?.isSelf) return;
  busy = true;
  try {
    let next;
    while ((next = nextRequest())) await review(next);
  } finally {
    busy = false;
  }
}
export const requestCount = () => game.users.filter((u) => !u.isGM).reduce((n, u) => n + requestsOf(u).length, 0);
function nextRequest() {
  for (const user of game.users)
    if (!user.isGM) for (const [id, text] of requestsOf(user)) if (!later.has(user.id + id)) return { user, id, text };
  return null;
}
async function review({ user, id, text }) {
  const done = () => user.unsetFlag(ID, `${KEY}.${id}`);
  let sheet = null;
  try {
    sheet = JSON.parse(text);
  } catch {}
  if (!sheet?.props || sheet.sourceId !== id) return done();
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: "Personnage proposé" },
    content: `<p><strong>${esc(user.name)}</strong> propose d'ajouter « ${esc(sheet.name)} » (${esc(systemOf(sheet).label)}), créé dans FicheRPG. Ce joueur en sera propriétaire.</p>`,
    buttons: [
      { action: "yes", label: "Ajouter", icon: "fas fa-check", default: true },
      { action: "no", label: "Refuser", icon: "fas fa-xmark" },
      { action: "later", label: "Plus tard", icon: "fas fa-clock" },
    ],
    rejectClose: false,
  });
  if (choice === "no") return done();
  if (choice !== "yes") return void later.add(user.id + id);
  try {
    await createFromSheet(sheet, { ownership: { default: 0, [user.id]: 3 } });
    await done();
    ui.notifications.info(`« ${esc(sheet.name)} » ajouté.`);
  } catch (e) {
    later.add(user.id + id); // gardée : le MJ peut la revoir depuis le menu Anthèse
    console.error(`${ID} |`, e);
    ui.notifications.error(`Anthèse : ${e.message}`);
  }
}

export function startRequests() {
  let mine = new Set(askedIds());
  Hooks.on("updateUser", (user) => {
    if (user.isSelf) {
      const now = new Set(askedIds());
      for (const id of mine) if (!now.has(id)) ui.notifications.info(game.actors.get(id) ? `Le MJ a ajouté « ${game.actors.get(id).name} ».` : "Le MJ n'a pas retenu le personnage que tu as proposé.");
      mine = now;
    }
    void reviewRequests();
  });
  void reviewRequests();
}
