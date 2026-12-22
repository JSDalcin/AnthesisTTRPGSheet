// Génère le personnage vierge (base des nouvelles fiches) à partir d'un export Foundry rempli.
// Usage : node tools/make-blank.mjs [source.json] [sortie.json]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { makeBlank } from "../app/systems/index.js";

const src = process.argv[2] ?? "fiches/Exemple1.json";
const out = process.argv[3] ?? "app/templates/anthese-v1.json";

const blank = makeBlank(JSON.parse(readFileSync(src, "utf8")));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(blank));
console.log(`Vierge écrit : ${out} (${Math.round(JSON.stringify(blank).length / 1024)} Ko, modèle ${blank.system.template})`);
