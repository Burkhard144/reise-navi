// Setzt Name, Anschrift, E-Mail und Aufsichtsbehörde des Herausgebers erst beim Bauen in config.js ein.
// Die Angaben stehen nicht im Repository, sondern im GitHub-Secret NAVI_HERAUSGEBER, in einer Zeile:
//   Name, Straße Nr., PLZ Ort | E-Mail | Datenschutz-Aufsichtsbehörde
// Aufruf: NAVI_HERAUSGEBER="…" node tools/herausgeber.mjs <Pfad zu config.js>
import { readFileSync, writeFileSync } from 'node:fs';

const OFFIZIELL = 'burkhard144/reise-navi';
const file = process.argv[2];
const raw = (process.env.NAVI_HERAUSGEBER || '').trim();
const ende = t => { console.error('Fehler: ' + t); process.exit(1); };

if (!file) ende('Pfad zu config.js fehlt');
if (!raw) {
  // Die offizielle App darf nie ohne Herausgeber erscheinen; Kopien tragen ihre Angaben in config.js oder im eigenen Secret ein.
  if ((process.env.GITHUB_REPOSITORY || '').toLowerCase() === OFFIZIELL)
    ende('Secret NAVI_HERAUSGEBER fehlt (Einstellungen → Secrets and variables → Actions)');
  console.log('Hinweis: kein NAVI_HERAUSGEBER gesetzt – es gelten die Angaben aus config.js');
  process.exit(0);
}
const teile = raw.split('|').map(s => s.trim());
if (teile.length !== 3 || teile.some(s => !s) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(teile[1]))
  ende('NAVI_HERAUSGEBER muss so aussehen: Name, Anschrift | E-Mail | Aufsichtsbehörde');

let js = readFileSync(file, 'utf8');
['NAVI_OWNER', 'NAVI_CONTACT', 'NAVI_AUTHORITY'].forEach((k, i) => {
  const re = new RegExp('^window\\.' + k + ' = .*;$', 'm');
  if (!re.test(js)) ende(k + ' steht nicht in config.js');
  js = js.replace(re, () => 'window.' + k + ' = ' + JSON.stringify(teile[i]) + ';');
});
writeFileSync(file, js);
console.log('Herausgeberangaben eingesetzt');
