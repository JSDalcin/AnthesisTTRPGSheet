// Textes riches : ne garde que la mise en forme simple, sans attribut (les fiches viennent d'autres personnes).
// Partagé entre l'app et le module Foundry ; a besoin du DOM.
const ALLOWED_TAGS = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "S", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "BLOCKQUOTE", "SPAN", "DIV"]);
const DROPPED_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "SVG", "MATH"]);

export function sanitize(html) {
  const doc = new DOMParser().parseFromString(String(html ?? ""), "text/html");
  const out = document.createElement("div");
  const copy = (src, dst) => {
    for (const n of src.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) dst.append(n.textContent);
      else if (n.nodeType === Node.ELEMENT_NODE) {
        if (ALLOWED_TAGS.has(n.tagName)) {
          const el = document.createElement(n.tagName.toLowerCase());
          copy(n, el);
          dst.append(el);
        } else if (!DROPPED_TAGS.has(n.tagName)) copy(n, dst);
      }
    }
  };
  copy(doc.body, out);
  return out.innerHTML;
}
