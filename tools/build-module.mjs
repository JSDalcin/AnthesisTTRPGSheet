// Assemble le module Foundry : foundry/anthese-link + une copie complète de l'app (app/).
// Usage : node tools/build-module.mjs [dossier de sortie, par défaut build/foundry]
// La CI en fait une archive zip et la publie avec l'app (voir .github/workflows/pages.yml).
import { cpSync, copyFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve, basename } from "node:path";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(process.argv[2] ?? join(ROOT, "build/foundry"));
const mod = join(out, "anthese-link");
// Inutiles dans Foundry : tests, et ce qui ne sert qu'à installer l'app sur un appareil
const SKIP = new Set(["test-model.js", "package.json", "sw.js", "manifest.webmanifest"]);

rmSync(mod, { recursive: true, force: true });
mkdirSync(mod, { recursive: true });
cpSync(join(ROOT, "foundry/anthese-link"), mod, { recursive: true });
cpSync(join(ROOT, "app"), join(mod, "app"), { recursive: true, filter: (f) => !SKIP.has(basename(f)) });
copyFileSync(join(mod, "module.json"), join(out, "module.json"));
console.log(`Module ${JSON.parse(readFileSync(join(mod, "module.json"), "utf8")).version} assemblé dans ${mod}`);
