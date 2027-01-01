// L'app affichée dans la page de Foundry, avec les personnages du monde comme coffre.
// Foundry sert les pages .html de ses dossiers en texte brut et interdit de les mettre en cadre : on lit donc
// index.html nous-mêmes et on le donne à l'iframe (srcdoc), avec <base> pour retrouver ses fichiers.
// - Ordinateur : une fenêtre de Foundry. - Téléphone : tout l'écran, sans charger la carte.
import { ID } from "./actors.js";
import { addPanel, flushPanel, removePanel, openInPanel } from "./bridge.js";

const APP = () => `${new URL(foundry.utils.getRoute(`modules/${ID}/app`), location.origin).href}/`;

async function createFrame(options) {
  const res = await fetch(`${APP()}index.html`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`FicheRPG introuvable dans le module (${res.status}).`);
  const frame = document.createElement("iframe");
  frame.className = `${ID}-frame`;
  frame.title = "FicheRPG";
  frame.allow = "clipboard-write";
  frame.srcdoc = (await res.text())
    .replace("<html", '<html data-embed="foundry"')
    .replace("<head>", `<head><base href="${APP()}">`)
    .replace(/<link rel="manifest"[^>]*>/, "");
  addPanel(frame, options);
  return frame;
}
// Dernière saisie enregistrée et envoyée avant de retirer l'iframe
async function closeFrame(frame) {
  const win = frame?.contentWindow;
  if (!win) return;
  win.document.activeElement?.blur?.();
  await flushPanel(frame);
  removePanel(frame);
}
const can = (phone) => ({ create: Actor.canUserCreate(game.user), close: phone });

// --- Ordinateur -------------------------------------------------------------
let panel = null;
function panelClass() {
  return class FichePanel extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: `${ID}-panel`,
      window: { title: "FicheRPG", icon: "fas fa-seedling", resizable: true },
      position: { width: 460, height: 780 },
    };
    async _renderHTML() {
      return (this.frame ??= await createFrame({ open: this.openFirst, can: can(false) }));
    }
    _replaceHTML(frame, content) {
      if (!frame.isConnected) content.replaceChildren(frame); // recharger l'iframe perdrait la saisie en cours
    }
    _onFirstRender(context, options) {
      super._onFirstRender(context, options);
      // Pendant un déplacement ou un redimensionnement, l'iframe ne doit pas capter la souris
      const off = (on) => this.element.classList.toggle("moving", on);
      this.element.addEventListener("pointerdown", (e) => e.target.closest(".window-header, .window-resize-handle") && off(true), true);
      for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, () => off(false));
    }
    async _preClose(options) {
      await super._preClose(options);
      await closeFrame(this.frame);
    }
    _onClose(options) {
      super._onClose(options);
      panel = null;
    }
  };
}

// view : "level" ou "symbiosis" (montée guidée de ce personnage), ou "group" (vue de groupe, ou carte des Symbioses de ce personnage ; fenêtre plus large), "chronicle", ou "combat" (état des personnages du combat affiché)
export async function openPanel(actor = null, view = null) {
  const open = actor || view ? { id: actor?.id, view } : null;
  if (phoneRoot) {
    showPhone(true);
    if (open) openInPanel(phoneRoot.querySelector("iframe"), open);
    return;
  }
  const width = Math.min(view === "group" || view === "combat" ? 940 : 460, window.innerWidth - 40);
  if (panel) {
    if (panel.minimized) await panel.maximize();
    panel.bringToFront();
    if (panel.position.width < width) panel.setPosition({ width, left: Math.min(panel.position.left, window.innerWidth - width - 10) });
    if (open && panel.frame) openInPanel(panel.frame, open);
    return;
  }
  panel = new (panelClass())();
  panel.openFirst = open;
  const height = Math.min(780, window.innerHeight - 60);
  try {
    await panel.render({ force: true, position: { width, height, top: 30 } });
  } catch (e) {
    panel = null;
    throw e;
  }
}

// --- Téléphone --------------------------------------------------------------
let phoneRoot = null;
const isPhone = () => Math.min(screen.width, screen.height) < 600 && matchMedia("(pointer: coarse)").matches;
const phoneWanted = () => ({ always: true, never: false })[game.settings.get(ID, "phone")] ?? isPhone();

export function registerPhoneSettings() {
  game.settings.register(ID, "phone", {
    name: "Affichage téléphone",
    hint: "Montre les fiches en plein écran et ne charge pas la carte. Automatique : seulement sur un téléphone.",
    scope: "client",
    config: true,
    type: String,
    choices: { auto: "Automatique", always: "Toujours", never: "Jamais" },
    default: "auto",
    requiresReload: true,
  });
  game.settings.register(ID, "canvasOff", { scope: "client", config: false, type: Boolean, default: false });
}

// Pendant « setup » : les réglages de Foundry existent, la carte n'est pas encore préparée
export function prepareCanvas() {
  const on = phoneWanted();
  // On ne rétablit la carte que si c'est nous qui l'avons coupée
  if (on && !game.settings.get("core", "noCanvas")) {
    game.settings.set("core", "noCanvas", true);
    game.settings.set(ID, "canvasOff", true);
  } else if (!on && game.settings.get(ID, "canvasOff")) {
    game.settings.set("core", "noCanvas", false);
    game.settings.set(ID, "canvasOff", false);
  }
}
// Pendant « init » : l'écran des fiches cache le chargement de Foundry
export function preparePhone() {
  if (!phoneWanted()) return;
  phoneRoot = document.createElement("div");
  phoneRoot.id = `${ID}-phone`;
  phoneRoot.innerHTML = '<p class="wait">Ouverture de tes fiches…</p>';
  const back = document.createElement("button");
  back.type = "button";
  back.id = `${ID}-back`;
  back.innerHTML = '<i class="fas fa-seedling"></i> Mes fiches';
  back.addEventListener("click", () => showPhone(true));
  document.body.append(phoneRoot, back);
  showPhone(true);
}
function showPhone(on) {
  document.body.classList.toggle(`${ID}-phone-on`, on);
}
export async function startPhone() {
  if (!phoneRoot) return;
  Hooks.on(`${ID}.close`, () => showPhone(false));
  const mine = game.user.character;
  const frame = await createFrame({ open: mine?.isOwner ? { id: mine.id } : null, can: can(true) });
  phoneRoot.replaceChildren(frame);
}
