# Bibliothèques tierces (copiées telles quelles)

| Fichier | Projet | Version | Licence |
|---|---|---|---|
| `qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) — Kazuhiko Arase | 2.0.4 | MIT (en-tête du fichier) |
| `anthropic-sdk.mjs` | [SDK TypeScript officiel d'Anthropic](https://github.com/anthropics/anthropic-sdk-typescript), assemblé en un fichier par [esm.sh](https://esm.sh/@anthropic-ai/sdk@1.25.0/es2022/sdk.bundle.mjs) | 1.25.0 | Apache-2.0 (`anthropic-sdk.LICENSE`) |
| `almendra-700.woff2` | [Almendra](https://fonts.google.com/specimen/Almendra) — Ana Sanfelippo, police des titres (latin, via Fontsource) | 700 | OFL-1.1 (`almendra.LICENSE`) |
| `jsQR.js` | [jsQR](https://github.com/cozmo/jsQR) — Cosmo Wolfe | 1.4.0 | Apache-2.0 (`jsQR.LICENSE`) |

`jsQR.js` n'est chargé que si le navigateur n'a pas de lecteur de QR intégré (API BarcodeDetector).

`anthropic-sdk.mjs` n'est chargé que lorsqu'on demande une suggestion à l'assistant IA.
