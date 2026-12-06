// Prüft server.json: gültiges JSON, nur https-Adressen. Läuft bei GitHub nach jeder Änderung der Datei.
import { readFileSync } from 'node:fs';
const ok = u => typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d{2,5})?(\/[^\s"'<>]*)?$/i.test(u.trim());
let c;
try { c = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8')); }
catch (e) { console.error('Fehler: server.json ist kein gültiges JSON – ' + e.message); process.exit(1); }
const err = [];
for (const k of ['valhalla', 'photon']) if (k in c && !ok(c[k])) err.push(`"${k}" muss eine Adresse mit https:// sein`);
if ('overpass' in c && !(Array.isArray(c.overpass) && c.overpass.length && c.overpass.every(ok))) err.push('"overpass" muss eine Liste von https-Adressen sein');
if (err.length) { console.error('Fehler in server.json:\n- ' + err.join('\n- ')); process.exit(1); }
console.log('server.json ist in Ordnung:', JSON.stringify({ valhalla: c.valhalla, photon: c.photon, overpass: c.overpass }));
