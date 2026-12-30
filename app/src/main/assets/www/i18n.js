/* Sprachen – Camper App und Reise Navi (gleiche Datei; Quelle: Camper App, www/i18n.js)
   Beim ersten Start wird die Sprache gewählt (später in den Einstellungen änderbar). Gespeichert als camper.lang
   bzw. unter dem Namen aus data-key am <script>-Tag (Reise Navi: reisenavi.lang).
   Die App ist auf Deutsch geschrieben. Für jede andere Sprache liegt ein Sprachpaket in lang/<code>.js:
   eine Liste „deutscher Text → Übersetzung“, auch mit Platzhaltern {0} {1} für Zahlen und Namen.
   Dieses Skript übersetzt die Oberfläche beim Anzeigen (Texte, placeholder, title, aria-label, alt),
   außerdem Ansagen der Sprachausgabe und Rückfragen (alert, confirm, prompt).
   Für die Inhalte fragt es die Dienste in der gewählten Sprache: Orte (Photon, Nominatim) und Abbiegehinweise (Valhalla).
   Muss als erstes Skript im <head> stehen. Auf Deutsch tut es nichts. */
(function () {
'use strict';
// [Code, Name in der Sprache selbst, Sprachausgabe/Datum, Valhalla, Wikipedia, Photon]
const LANGS = [
  ['de', 'Deutsch', 'de-DE', 'de-DE', 'de', 'de'],
  ['en', 'English', 'en-GB', 'en-GB', 'en', 'en'],
  ['da', 'Dansk', 'da-DK', 'da-DK', 'da', ''],
  ['sv', 'Svenska', 'sv-SE', 'sv-SE', 'sv', ''],
  ['nb', 'Norsk', 'nb-NO', 'nb-NO', 'no', ''],
  ['fi', 'Suomi', 'fi-FI', 'fi-FI', 'fi', ''],
  ['nl', 'Nederlands', 'nl-NL', 'nl-NL', 'nl', ''],
  ['fr', 'Français', 'fr-FR', 'fr-FR', 'fr', 'fr'],
  ['es', 'Español', 'es-ES', 'es-ES', 'es', ''],
  ['pt', 'Português', 'pt-PT', 'pt-PT', 'pt', ''],
  ['it', 'Italiano', 'it-IT', 'it-IT', 'it', 'it'],
  ['hr', 'Hrvatski', 'hr-HR', 'en-GB', 'hr', ''],
  ['pl', 'Polski', 'pl-PL', 'pl-PL', 'pl', ''],
  ['cs', 'Čeština', 'cs-CZ', 'cs-CZ', 'cs', ''],
  ['ru', 'Русский', 'ru-RU', 'ru-RU', 'ru', '']];
// Sprachpakete, die fertig sind
const READY = ['de', 'en', 'nl', 'fr', 'da', 'it', 'sv', 'nb', 'es', 'pt', 'fi', 'hr', 'pl', 'cs', 'ru'];
const KEY = (document.currentScript && document.currentScript.dataset && document.currentScript.dataset.key) || 'camper.lang';
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return typeof v === 'string' ? v : null; } catch (e) { return null; } };
let chosen = read();
const code = chosen && READY.includes(chosen) ? chosen : 'de';
const L = LANGS.find(x => x[0] === code);
const base = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '');

// ---------- Wörterbuch ----------
const D = Object.create(null), FMT = Object.create(null), P = [], cache = new Map();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = s => s.replace(/\s+/g, ' ').trim();
function add(dict) {
  for (const k in dict) {
    let v = dict[k]; if (v === '\u2205') v = ''; else if (v == null || v === '' || (v === k && !/\{\d+\}/.test(k))) continue;   // ∅ = leer; gleiche Muster bleiben (Teile werden übersetzt)
    const key = norm(k);
    if (!/\{\d+\}/.test(key)) { D[key] = v; continue; }
    FMT[key] = v;
    // Muster: feste Teile und Platzhalter; direkt aufeinanderfolgende Platzhalter werden zu einem
    const bits = key.split(/(\{\d+\})/).filter(x => x !== '');
    let re = '^', grp = 0; const map = {}, lit = []; let prevPh = false, lastGrp = 0;
    for (const b of bits) {
      const m = b.match(/^\{(\d+)\}$/);
      if (m) { if (!prevPh) { grp++; re += '(.*?)'; lastGrp = grp; map[m[1]] = grp; } else map[m[1]] = -lastGrp; prevPh = true; }
      else { re += esc(b); lit.push(b); prevPh = false; }
    }
    re += '$';
    const keyLit = lit.reduce((a, b) => b.length > a.length ? b : a, '');
    if (keyLit.replace(/[^A-Za-zÀ-ɏЀ-ӿ]/g, '').length < 2) continue;
    P.push({ re: new RegExp(re), map, out: v, key: keyLit, len: lit.join('').length });
  }
  P.sort((a, b) => b.len - a.len);
  cache.clear();
}
const LETTER = /[A-Za-zÄÖÜäöüß]/, WORD = /[A-Za-zÄÖÜäöüß]{2}/, PH = /\{(\d+)(?:#([^}]*)|\|([^|}]*)(?:\|([^}]*))?)?\}/g;
// Mehrzahl nach den Regeln der Sprache: {0#one=минута|few=минуты|many=минут|other=минуты} – die Zahl steckt in {0}
let PR = null; try { PR = new Intl.PluralRules(L[2]); } catch (e) {}
const UNITS = code === 'ru' ? { 'km/h': 'км/ч', km: 'км', m: 'м', t: 'т', h: 'ч' } : null;
function plural(c, forms) {
  const f = {}; for (const x of forms.split('|')) { const i = x.indexOf('='); if (i > 0) f[x.slice(0, i)] = x.slice(i + 1); }
  const m = String(c).match(/\d+(?:[.,]\d+)?/), n = m ? parseFloat(m[0].replace(',', '.')) : NaN;
  let cat = 'other'; try { if (PR && !isNaN(n)) cat = PR.select(n); } catch (e) {}
  return f[cat] != null ? f[cat] : f.other != null ? f.other : f.many != null ? f.many : '';
}
function tr(s, depth) {
  let v = D[s]; if (v != null) return v;
  // Satzanfang groß geschrieben („In deiner Nähe …“), im Paket klein
  const lc = s[0].toLowerCase() + s.slice(1); if (lc !== s && (v = D[lc]) != null) return v && v[0].toUpperCase() + v.slice(1);
  if (depth > 3) return null;
  // Passen mehrere Muster, gewinnt das mit den wenigsten unübersetzten Wörtern in den Platzhaltern (bei Gleichstand das längste)
  let best = null, bestBad = Infinity, tries = 0;
  for (const p of P) {
    if (s.indexOf(p.key) < 0) continue;
    const m = p.re.exec(s); if (!m) continue;
    let bad = 0;
    // {0} = Wert (übersetzt), {1|s} = „s“ wenn {1} nicht leer ist, {1|a|b} = sonst „b“ (Mehrzahl-Endungen)
    const out = p.out.replace(PH, (_, i, pf, a, b) => {
      const g = p.map[i], c = g == null || g < 0 ? '' : (m[g] || '');
      if (pf !== undefined) return plural(c, pf);
      if (a !== undefined) return c ? a : (b || '');
      if (!c) return '';
      const y = part(c, depth + 1); if (y === c && WORD.test(c)) bad++;
      return y;
    });
    if (bad < bestBad) { best = out; bestBad = bad; }
    if (!bad || ++tries >= 4) break;
  }
  if (best != null) return best;
  // zusammengesetzte Zeilen „A · B“, „A – B“
  for (const sep of [' · ', ' – ', ' | ', ', ']) if (s.includes(sep)) {
    const a = s.split(sep); let hit = false;
    const o = a.map(x => { const y = part(x, depth + 1); if (y !== x) hit = true; return y; });
    if (hit) return o.join(sep);
  }
  // Satzzeichen am Ende oder Anfang
  const m = s.match(/^([„“"'(\[]*)(.*?)([:.!?…,;)\]“"']*)$/);
  if (m && (m[1] || m[3]) && m[2]) { const y = D[m[2]]; if (y != null) return m[1] + y + m[3]; }
  // Einheiten hinter Zahlen in kyrillischer Schrift („12 km“ → „12 км“)
  if (UNITS) { const u = s.match(/^([\d\s.,–-]*\d) ?(km\/h|km|m|t|h)$/); if (u) return u[1] + '\u00a0' + UNITS[u[2]]; }
  return null;
}
// Teilstück übersetzen, Leerzeichen am Rand behalten
function part(c, depth) {
  const m = c.match(/^(\s*)([\s\S]*?)(\s*)$/); if (!m[2] || !LETTER.test(m[2])) return c;
  const y = tr(m[2], depth); return y == null ? c : m[1] + y + m[3];
}
// Text mit Platzhaltern bauen: fmt('{0} wurde {1} erwähnt.', a, b) – übersetzt, wenn das Sprachpaket die Vorlage kennt
function fmt(key, ...a) { const k = norm(String(key)), v = code !== 'de' && FMT[k] != null ? FMT[k] : k; return v.replace(PH, (_, i, pf, x, y) => { const c = a[i] != null ? String(a[i]) : ''; return pf !== undefined ? plural(c, pf) : x !== undefined ? (c ? x : (y || '')) : c; }); }
function t(s) {
  if (code === 'de' || s == null) return s;
  s = String(s);
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/), core = norm(m[2]);
  if (!core || !LETTER.test(core)) return s;
  let r = cache.get(core);
  if (r === undefined) { r = tr(core, 0); if (cache.size > 6000) cache.clear(); cache.set(core, r); }
  return r == null ? s : m[1] + r + m[3];
}

// ---------- Oberfläche übersetzen ----------
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const SKIP = 'script,style,textarea,pre,code,.ms,.material-symbols-rounded,[contenteditable="true"],[data-noi18n]';
// Hinweise (placeholder, title …) auch an Eingabefeldern übersetzen, deren Inhalt aber nie
const SKIP_A = 'script,style,.ms,.material-symbols-rounded,[data-noi18n]';
const doneT = new WeakMap(), doneA = new WeakMap();
function txText(n) {
  const v = n.nodeValue; if (!v || doneT.get(n) === v) return;
  const p = n.parentElement; if (!p || p.closest(SKIP)) { doneT.set(n, v); return; }
  const r = t(v); doneT.set(n, r);
  if (r !== v) n.nodeValue = r;
}
function txAttr(el, a) {
  const v = el.getAttribute(a); if (!v) return;
  let o = doneA.get(el); if (!o) { o = {}; doneA.set(el, o); }
  if (o[a] === v) return;
  const r = t(v); o[a] = r; if (r !== v) el.setAttribute(a, r);
}
function txEl(el) {
  if (el.closest && el.closest(SKIP_A)) return;
  for (const a of ATTRS) if (el.hasAttribute(a)) txAttr(el, a);
  if (el.tagName === 'INPUT' && /^(button|submit)$/i.test(el.type) && el.value) { const r = t(el.value); if (r !== el.value) el.value = r; }
}
function walk(root) {
  if (root.nodeType === 3) { txText(root); return; }
  if (root.nodeType !== 1) return;
  txEl(root);
  if (root.closest(SKIP)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.nodeType === 1 && n.matches(SKIP) ? (txEl(n), NodeFilter.FILTER_REJECT) : NodeFilter.FILTER_ACCEPT });
  let n; while ((n = w.nextNode())) { if (n.nodeType === 3) txText(n); else txEl(n); }
}
function start() {
  if (code === 'de') return;
  const mo = new MutationObserver(recs => {
    for (const r of recs) {
      if (r.type === 'characterData') txText(r.target);
      else if (r.type === 'attributes') { if (r.target.nodeType === 1 && !r.target.closest(SKIP_A)) txAttr(r.target, r.attributeName); }
      else for (const n of r.addedNodes) walk(n);
    }
  });
  mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  if (document.body) walk(document.body);
  document.addEventListener('DOMContentLoaded', () => walk(document.body));
}

// ---------- Ansagen, Rückfragen, Dienste ----------
function hooks() {
  if (code === 'de') return;
  for (const k of ['alert', 'confirm', 'prompt']) {
    const o = window[k]; if (typeof o !== 'function') continue;
    window[k] = function (msg, ...rest) { return o.call(window, t(msg == null ? '' : String(msg)), ...rest); };
  }
  // Web-Sprachausgabe: deutsche Ansagen in der gewählten Sprache sprechen
  if ('speechSynthesis' in window) {
    try {
      const ss = window.speechSynthesis, sp = ss.speak.bind(ss);
      const vFor = () => { try { const v = ss.getVoices(), c = L[2].toLowerCase(); return v.find(x => x.lang.toLowerCase().replace('_', '-') === c) || v.find(x => x.lang.toLowerCase().startsWith(code === 'nb' ? 'n' : code)) || null; } catch (e) { return null; } };
      ss.speak = u => {
        try { if (u && (!u.lang || /^de/i.test(u.lang))) { u.text = t(u.text); u.lang = L[2]; if (!u.voice || !u.voice.lang.toLowerCase().startsWith(code === 'nb' ? 'n' : code)) u.voice = vFor(); } } catch (e) {}
        return sp(u);
      };
    } catch (e) {}
  }
  // Orte und Abbiegehinweise in der gewählten Sprache abfragen
  const of = window.fetch;
  if (typeof of === 'function') window.fetch = function (input, init) {
    try {
      let url = typeof input === 'string' ? input : input && input.url;
      if (typeof input === 'string' && url) {
        if (/photon\.komoot\.io|\/photon\b/.test(url) && /[?&]lang=de\b/.test(url)) url = L[5] ? url.replace(/([?&])lang=de\b/, '$1lang=' + L[5]) : url.replace(/([?&])lang=de\b&?/, '$1').replace(/[?&]$/, '');
        if (/nominatim/.test(url)) url = url.replace(/accept-language=de\b/, 'accept-language=' + code);
        // Valhalla per GET (/route?json=…): Sprache steckt verschlüsselt in der Adresse
        if (url.indexOf('%22language%22%3A%22de-DE%22') >= 0) url = url.split('%22language%22%3A%22de-DE%22').join('%22language%22%3A%22' + encodeURIComponent(L[3]) + '%22');
        if (url.indexOf('"language":"de-DE"') >= 0) url = url.split('"language":"de-DE"').join('"language":"' + L[3] + '"');
        // TomTom-Verkehrsmeldungen
        if (/api\.tomtom\.com/.test(url)) url = url.replace(/([?&])language=de-DE\b/, '$1language=' + ({ nb: 'no-NO', hr: 'en-GB' }[code] || L[2]));
        input = url;
      }
      if (init && typeof init.body === 'string' && init.body.indexOf('"language":"de-DE"') >= 0) init = Object.assign({}, init, { body: init.body.split('"language":"de-DE"').join('"language":"' + L[3] + '"') });
      if (init && init.headers && !(init.headers instanceof Headers) && init.headers['Accept-Language'] === 'de-DE') init = Object.assign({}, init, { headers: Object.assign({}, init.headers, { 'Accept-Language': L[2] + ',en;q=0.5' }) });
    } catch (e) {}
    return of.call(this, input, init);
  };
  // Sprache an die Android-App melden (Spracherkennung, Vorlesen)
  try { const b = window.CamperBridge || window.AndroidBridge; if (b && b.setLang) b.setLang(L[2]); } catch (e) {}
}

// ---------- Sprachwahl ----------
function pick(first) {
  if (document.getElementById('i18nPick')) return;
  const nav = (navigator.languages || [navigator.language || 'de']).map(x => String(x).toLowerCase().slice(0, 2).replace('no', 'nb'));
  const pre = first ? (nav.find(x => READY.includes(x)) || 'de') : code;
  const st = document.createElement('style');
  st.textContent = `#i18nPick{position:fixed;inset:0;z-index:2147483000;background:linear-gradient(180deg,#9AD4FF,#4DB0FA 45%,#2490EC);display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom));font:15px/1.4 Overpass,system-ui,sans-serif;color:#0f2b4a}
#i18nPick .ip{width:100%;max-width:440px;max-height:100%;overflow:auto;background:rgba(255,255,255,.9);border-radius:22px;box-shadow:0 14px 40px rgba(21,93,166,.35);padding:18px 16px 14px}
#i18nPick h2{margin:0 0 2px;font-size:21px;text-align:center}#i18nPick .ipsub{margin:0 0 14px;text-align:center;color:#4a6584;font-size:13px}
#i18nPick .ipl{display:grid;grid-template-columns:1fr 1fr;gap:9px}
#i18nPick button{border:0;cursor:pointer;border-radius:14px;padding:13px 10px;font:inherit;font-weight:700;color:#0f2b4a;background:linear-gradient(180deg,#fff,#e2f0fd);box-shadow:0 4px 0 #b4d3f1,0 8px 14px rgba(21,93,166,.16);text-align:center}
#i18nPick button.on{color:#fff;background:linear-gradient(180deg,#9AD4FF,#4DB0FA 48%,#2490EC);box-shadow:0 4px 0 #1A6FC2,0 8px 16px rgba(21,93,166,.35)}
#i18nPick button:active{transform:translateY(3px)}#i18nPick .ipx{display:block;margin:14px auto 0;background:none;box-shadow:none;color:#155DA6;font-weight:600;padding:6px}
#i18nPick .ipn{margin:12px 0 0;text-align:center;color:#4a6584;font-size:12px}`;
  const box = document.createElement('div'); box.id = 'i18nPick'; box.setAttribute('data-noi18n', ''); box.setAttribute('role', 'dialog');
  const ready = LANGS.filter(x => READY.includes(x[0]));
  box.innerHTML = `<div class="ip"><h2>Sprache / Language</h2><p class="ipsub">Wähle die Sprache der App<br>Choose the app language</p>
    <div class="ipl">${ready.map(x => `<button type="button" data-l="${x[0]}" class="${x[0] === pre ? 'on' : ''}" aria-pressed="${x[0] === pre}" lang="${x[0]}">${x[1]}</button>`).join('')}</div>
    ${first ? '' : `<button type="button" class="ipx" data-x>${code === 'de' ? 'Abbrechen' : (D['Abbrechen'] || 'Cancel')}</button>`}</div>`;
  document.head.appendChild(st);
  (document.body || document.documentElement).appendChild(box);
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('x' in b.dataset) { box.remove(); st.remove(); return; }
    set(b.dataset.l);
  });
}
function set(c) {
  if (!READY.includes(c)) return;
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {}
  if (c === code) { const b = document.getElementById('i18nPick'); if (b) b.remove(); return; }
  location.reload();
}

// Kartenbeschriftung in der gewählten Sprache (sonst Name vor Ort)
function nameExpr() {
  const k = code === 'nb' ? ['name:nb', 'name:no'] : [`name:${code}`];
  const e = ['coalesce']; k.forEach(x => e.push(['get', x]));
  if (code === 'de' || code === 'en') e.push(['get', `name_${code}`]);
  if (code !== 'ru') e.push(['get', 'name:latin']);
  e.push(['get', 'name']); return e;
}

window.I18N = { code, name: L[1], loc: L[2], tts: L[2], vh: L[3], wp: L[4], langs: LANGS, ready: READY, chosen: !!chosen,
  t, fmt, add, pick: () => pick(false), set, nameExpr, has: s => D[norm(String(s))] != null };
try { document.documentElement.lang = code; } catch (e) {}
if (code !== 'de' && base) document.write(`<script src="${base}lang/${code}.js"><\/script>`);
hooks();
start();
// erster Start: Sprache wählen lassen
if (!chosen) {
  const go = () => pick(true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
}
})();
