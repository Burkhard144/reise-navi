// Baut Reise Navi als Web-App (für iPhone und jeden Browser) in den Ordner web-dist.
// Gleicher Code wie die Android-App (app/src/main/assets/www), Kartenprogramm und Schrift eingebaut.
// Aufruf: npm install && node tools/build-web.mjs   (bei GitHub erledigt das der Ablauf .github/workflows/pages.yml)
import { cpSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vendorize } from './vendor.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'web-dist');

try {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'app/src/main/assets/www'), out, { recursive: true });
  if (/NAVI_KX/.test(readFileSync(join(out, 'config.js'), 'utf8'))) throw new Error('config.js enthält Zugangsschlüssel');
  vendorize(out);
  console.log('Reise Navi (Web) gebaut → web-dist');
} catch (e) { console.error('Fehler:', e.message); process.exit(1); }
