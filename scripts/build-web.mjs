#!/usr/bin/env node
/**
 * Zero-dependency bundler that packs Signal Relay's deterministic engine,
 * tactile SVG UI, and CSS into a self-contained single-file HTML bundle
 * for GitHub Pages (`docs/index.html`) and ModelScope Studio (`modelscope_space/index.html`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MODULE_ORDER = [
  'src/engine/prng.mjs',
  'src/engine/circuit.mjs',
  'src/engine/solver.mjs',
  'src/engine/generator.mjs',
  'src/engine/validator.mjs',
  'src/engine/leaderboard.mjs',
  'src/engine/tutorial.mjs',
  'src/ui/audio.mjs',
  'src/ui/i18n.mjs',
  'src/ui/board.mjs',
  'src/ui/app.mjs',
];

function stripImportsAndExports(source) {
  return source
    // Remove multiline or single-line import statements
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    // Remove re-export statements
    .replace(/^\s*export\s+\*\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    // Convert `export function / const / class` to plain declarations
    .replace(/^\s*export\s+(async\s+function|function|const|let|class)\s+/gm, '$1 ');
}

const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const jsChunks = MODULE_ORDER.map((relPath) => {
  const raw = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  return `// --- [${relPath}] ---\n${stripImportsAndExports(raw).trim()}`;
});

const inlineIconSvg = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#171b22"/><path d="M18 46 L18 32 Q18 18 32 18 L48 18" fill="none" stroke="#fbbf24" stroke-width="7" stroke-linecap="round"/><circle cx="48" cy="18" r="6" fill="#10b981"/></svg>`
);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Signal Relay · 信号中继 — Daily Logic Circuit</title>
  <meta name="description" content="A tactile 60-second daily spatial logic &amp; circuit-breaking puzzle. Rotate relays, splitters, phase inverters, and AND/XOR gates within exact BFS par." />
  <link rel="icon" href="data:image/svg+xml,${inlineIconSvg}" />
  <style>
${css}
  </style>
</head>
<body>
  <div id="app" style="width:100%;display:flex;justify-content:center"></div>
  <script type="module">
${jsChunks.join('\n\n')}

const root = document.getElementById('app');
window.__SIGNAL_RELAY_APP__ = mountSignalRelayApp(root);
  </script>
</body>
</html>
`;

const docsOut = path.join(ROOT, 'docs/index.html');
const msOut = path.join(ROOT, 'modelscope_space/index.html');

fs.writeFileSync(docsOut, html, 'utf8');
fs.writeFileSync(msOut, html, 'utf8');

console.log(`Built self-contained bundle (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB):`);
console.log(`  -> docs/index.html`);
console.log(`  -> modelscope_space/index.html`);
