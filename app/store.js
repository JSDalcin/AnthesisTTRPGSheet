// Où l'app range ses données.
// - Seule (navigateur, PWA) : localStorage, comme toujours.
// - Affichée dans Foundry (module anthese-link) : les personnages de Foundry SONT le coffre. Les fiches ne vivent
//   qu'en mémoire ; seuls les réglages de l'appareil (police, épingles…) restent dans localStorage.
export const embedded = globalThis.document?.documentElement?.dataset?.embed === "foundry";

const memory = new Map();
const volatile = (k) => embedded && /^ficherpg\.(sheets\.(v1|backup)|foundry\.|link\.)/.test(k);

export const store = {
  getItem: (k) => (volatile(k) ? memory.get(k) ?? null : localStorage.getItem(k)),
  setItem: (k, v) => (volatile(k) ? void memory.set(k, String(v)) : localStorage.setItem(k, v)),
  removeItem: (k) => (volatile(k) ? void memory.delete(k) : localStorage.removeItem(k)),
};
