// Turns the production build into ONE self-contained "Admin Panel.html"
// that opens by double-click (file://), without a web server.
// Usage: npm run build:file   ->   dist-file/Admin Panel.html
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = existsSync(join(root, 'dist/browser')) ? join(root, 'dist/browser') : join(root, 'dist');
let html = readFileSync(join(browser, 'index.html'), 'utf8');

const favicon = `data:image/png;base64,${readFileSync(join(browser, 'favicon.png')).toString('base64')}`;
const safe = (code) => code.replace(/<\/script/gi, '<\\/script').replace(/favicon\.png/g, favicon);

// Stylesheets (Angular may emit a preload <link> plus a stylesheet <link>, or a noscript fallback).
html = html.replace(/<noscript><link rel="stylesheet" href="[^"]+"><\/noscript>/g, '');
html = html.replace(/<link rel="stylesheet" href="([^"]+)"[^>]*>/g, (_m, href) => `<style>${readFileSync(join(browser, href), 'utf8')}</style>`);
html = html.replace(/<link rel="modulepreload" href="[^"]+">/g, '');

// Module scripts, in order.
html = html.replace(/<script src="([^"]+)" type="module"><\/script>/g, (_m, src) => {
  const code = readFileSync(join(browser, src), 'utf8');
  if (/\bimport\s*\(|^\s*import\s/m.test(code.slice(0, 2000)) && /from"\.\//.test(code)) {
    throw new Error(`${src} imports other chunks; the single-file build needs one bundle.`);
  }
  return `<script type="module">${safe(code)}</script>`;
});

// Hash routing needs no <base>; on file:// a base would point the router at the folder.
html = html.replace('<base href="/">', '');
html = html.replace(/href="favicon\.png"/g, `href="${favicon}"`);

if (/<script src=|<link rel="stylesheet" href=/.test(html)) throw new Error('Some files were not inlined.');

const outDir = join(root, 'dist-file');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'Admin Panel.html'), html);
console.log(`Wrote dist-file/Admin Panel.html (${Math.round(html.length / 1024)} KB)`);
