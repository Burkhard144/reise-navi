// Packt Kartenprogramm (MapLibre GL JS) und Schrift (Overpass) direkt in die App,
// damit beim Start nichts von unpkg.com oder Google Fonts geladen wird (Datenschutz).
// Die Dateien kommen aus node_modules (vorher „npm install“), dazu die Lizenztexte.
// Aufruf: node tools/vendor.mjs <Ordner mit index.html>
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const WEIGHTS = ['400', '600', '800'];

function findLicense(dir) {
  const f = readdirSync(dir).find(n => /^licen[cs]e/i.test(n));
  if (!f) throw new Error('Lizenztext fehlt in ' + dir);
  return join(dir, f);
}

export function vendorize(www) {
  www = resolve(www);
  const ml = join(nm, 'maplibre-gl'), ov = join(nm, '@fontsource', 'overpass');
  if (!existsSync(ml) || !existsSync(ov)) throw new Error('Bitte zuerst „npm install“ ausführen');
  const v = join(www, 'vendor'), vo = join(v, 'overpass');
  mkdirSync(join(vo, 'files'), { recursive: true });

  // Kartenprogramm + Lizenz
  cpSync(join(ml, 'dist', 'maplibre-gl.js'), join(v, 'maplibre-gl.js'));
  cpSync(join(ml, 'dist', 'maplibre-gl.css'), join(v, 'maplibre-gl.css'));
  cpSync(findLicense(ml), join(v, 'LICENSE-maplibre.txt'));

  // Schrift: nur die drei benutzten Stärken und nur die Dateien, die deren CSS braucht
  for (const w of WEIGHTS) {
    const css = readFileSync(join(ov, w + '.css'), 'utf8');
    writeFileSync(join(vo, w + '.css'), css);
    for (const m of css.matchAll(/url\(\s*['"]?\.\/files\/([^'")]+)['"]?\s*\)/g))
      cpSync(join(ov, 'files', m[1]), join(vo, 'files', m[1]));
  }
  cpSync(findLicense(ov), join(vo, 'LICENSE.txt'));

  // index.html auf die eingebauten Dateien umstellen
  const p = join(www, 'index.html');
  let html = readFileSync(p, 'utf8');
  const swap = (re, to) => { if (!re.test(html)) throw new Error('Nicht gefunden: ' + re); html = html.replace(re, to); };
  // schon umgestellt (z. B. zweiter Lauf im selben Build)? Dann nur die Dateien auffrischen
  const done = html.includes('<script src="vendor/maplibre-gl.js"></script>') && !/unpkg\.com|fonts\.googleapis\.com/.test(html);
  if (!done) {
  swap(/<link rel="stylesheet" href="https:\/\/unpkg\.com\/maplibre-gl@[^"]+\/dist\/maplibre-gl\.css">/, '<link rel="stylesheet" href="vendor/maplibre-gl.css">');
  swap(/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\n?/, '');
  swap(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+">/, WEIGHTS.map(w => `<link rel="stylesheet" href="vendor/overpass/${w}.css">`).join('\n'));
  swap(/<script src="https:\/\/unpkg\.com\/maplibre-gl@[^"]+\/dist\/maplibre-gl\.js"><\/script>/, '<script src="vendor/maplibre-gl.js"></script>');
  }
  if (/unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html)) throw new Error('Es sind noch externe Bibliotheken eingebunden');
  writeFileSync(p, html);
  console.log('Kartenprogramm und Schrift eingebaut →', v);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { vendorize(process.argv[2] || join(root, 'app/src/main/assets/www')); }
  catch (e) { console.error('Fehler:', e.message); process.exit(1); }
}
