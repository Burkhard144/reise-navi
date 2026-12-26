/* Netz – Mobilfunk unterwegs und am Platz, dazu eine grobe Starlink-Sicht nach Norden
   Gemeinsam genutzt von der Reise-Navi und der Camper App (dort als navi/netz.js).
   Netz.now() → aktuelle Messung des Handys (nur Android-App: Netzart 2G–5G, Stärke 0–4, dBm, Anbieter)
   Netz.sample(lat, lon) → unterwegs aufzeichnen (höchstens alle 20 s / 150 m), nur auf dem Handy gespeichert
   Netz.near(lat, lon, r) → eigene Messungen in der Nähe · Netz.cells(bounds) → für die Karte
   Netz.rate(key, v) / Netz.rating(key) → eigene Bewertung eines Platzes (auch auf dem iPhone)
   Netz.sky(lat, lon) → Gelände-Horizont aus Höhendaten (Open-Meteo, Copernicus DEM) und Bäume/Gebäude aus OpenStreetMap */
(function () {
'use strict';
const KEY = 'netz.v1', RATE = 'netz.rate.v1', GRID = 300, MAXC = 25000;
const TECH = { '5G': 5, '4G': 4, '3G': 3, '2G': 2 }, TECHN = { 5: '5G', 4: '4G/LTE', 3: '3G', 2: '2G', 0: '' };
const LVL = ['kein Netz', 'sehr schwach', 'schwach', 'gut', 'sehr gut'];
const COL = ['#D32F2F', '#F59E0B', '#4DB0FA', '#1F7FDB', '#155DA6'];
const R = Math.PI / 180;
const dist = (a, b) => { const dLa = (b[0] - a[0]) * R, dLo = (b[1] - a[1]) * R, x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(b[0] * R) * Math.sin(dLo / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(x)); };
const brg = (a, b) => { const y = Math.sin((b[1] - a[1]) * R) * Math.cos(b[0] * R), x = Math.cos(a[0] * R) * Math.sin(b[0] * R) - Math.sin(a[0] * R) * Math.cos(b[0] * R) * Math.cos((b[1] - a[1]) * R); return (Math.atan2(y, x) / R + 360) % 360; };
const dest = (p, az, d) => { const k = d / 6371000, a = az * R, la = p[0] * R, lo = p[1] * R;
  const la2 = Math.asin(Math.sin(la) * Math.cos(k) + Math.cos(la) * Math.sin(k) * Math.cos(a));
  const lo2 = lo + Math.atan2(Math.sin(a) * Math.sin(k) * Math.cos(la), Math.cos(k) - Math.sin(la) * Math.sin(la2)); return [la2 / R, lo2 / R]; };
const day = () => Math.floor(Date.now() / 864e5);

// ---------- Messen (Android-App) ----------
function can() { return !!(window.AndroidBridge && typeof AndroidBridge.netInfo === 'function'); }
function now() {
  if (!can()) return null;
  try {
    const j = JSON.parse(AndroidBridge.netInfo() || '{}');
    if (j.sim === false) return { ok: false, why: 'Keine SIM-Karte' };
    const lvl = typeof j.level === 'number' ? Math.max(0, Math.min(4, j.level)) : null;
    const tech = TECH[j.tech] || (lvl ? 1 : 0);
    return { ok: lvl != null, level: lvl, tech, techName: TECHN[tech] || (tech ? 'Mobilfunk' : ''), dbm: j.dbm != null ? j.dbm : null, op: j.op || '', wifi: !!j.wifi, cell: !!j.cell, down: j.down || 0 };
  } catch (e) { return null; }
}
function label(m) { if (!m || m.level == null) return 'unbekannt'; return (m.level === 0 ? 'kein Netz' : (TECHN[m.tech] ? TECHN[m.tech] + ' · ' : '') + LVL[m.level]); }

// ---------- Speicher: Raster aus etwa 370 × 240 m großen Feldern ----------
let DB = null, dirty = 0, saveT = 0;
function db() { if (DB) return DB; try { DB = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { DB = {}; } if (!DB.c) DB.c = {}; return DB; }
function persist() {
  clearTimeout(saveT); saveT = setTimeout(() => {
    try {
      const c = db().c, ks = Object.keys(c);
      if (ks.length > MAXC) ks.sort((a, b) => c[a][4] - c[b][4]).slice(0, ks.length - MAXC).forEach(k => delete c[k]);
      localStorage.setItem(KEY, JSON.stringify(DB)); dirty = 0;
    } catch (e) {}
  }, 1500);
}
const cellKey = (lat, lon) => Math.round(lat * GRID) + ',' + Math.round(lon * GRID);
function put(lat, lon, m) {
  const c = db().c, k = cellKey(lat, lon), v = c[k] || [m.level, 0, 0, 0, 0];   // [beste Stufe, Summe, Anzahl, beste Netzart, Tag]
  v[0] = Math.max(v[0], m.level); v[1] += m.level; v[2]++; v[3] = Math.max(v[3], m.tech || 0); v[4] = day();
  if (v[2] > 200) { v[1] = Math.round(v[1] / 2); v[2] = Math.round(v[2] / 2); }
  c[k] = v; dirty++; persist();
}
let last = null;
function sample(lat, lon, force) {
  if (!can() || !isFinite(lat) || !isFinite(lon)) return null;
  const t = Date.now();
  if (!force && last && (t - last.t < 20000 || (dist(last.p, [lat, lon]) < 150 && t - last.t < 120000))) return null;
  const m = now(); if (!m || !m.ok) return null;
  last = { t, p: [lat, lon], m }; put(lat, lon, m); return m;
}
function near(lat, lon, r) {
  r = r || 400; const c = db().c, out = { n: 0, best: -1, sum: 0, tech: 0, day: 0, cells: 0 };
  const dl = Math.ceil(r / 111320 * GRID) + 1, dn = Math.ceil(r / (111320 * Math.cos(lat * R)) * GRID) + 1, la0 = Math.round(lat * GRID), lo0 = Math.round(lon * GRID);
  for (let a = la0 - dl; a <= la0 + dl; a++) for (let b = lo0 - dn; b <= lo0 + dn; b++) {
    const v = c[a + ',' + b]; if (!v) continue;
    if (dist([lat, lon], [a / GRID, b / GRID]) > r + 200) continue;
    out.cells++; out.n += v[2]; out.sum += v[1]; out.best = Math.max(out.best, v[0]); out.tech = Math.max(out.tech, v[3]); out.day = Math.max(out.day, v[4]);
  }
  if (!out.cells) return null;
  out.avg = out.sum / Math.max(1, out.n); out.level = Math.round(out.avg); out.date = new Date(out.day * 864e5);
  return out;
}
function cells(b) {   // b: {s, w, n, e}
  const c = db().c, out = [];
  for (const k in c) { const i = k.indexOf(','), la = +k.slice(0, i) / GRID, lo = +k.slice(i + 1) / GRID;
    if (la < b.s || la > b.n || lo < b.w || lo > b.e) continue; const v = c[k];
    out.push({ lat: la, lon: lo, level: Math.round(v[1] / Math.max(1, v[2])), best: v[0], tech: v[3] }); if (out.length > 6000) break; }
  return out;
}
function geojson(b) {
  return { type: 'FeatureCollection', features: cells(b).map(x => ({ type: 'Feature', properties: { l: x.level, t: x.tech, c: COL[x.level] }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } })) };
}
function count() { return Object.keys(db().c).length; }
function clear() { DB = { c: {} }; try { localStorage.removeItem(KEY); } catch (e) {} }
// eigene Bewertung: 0 kein Netz … 3 gut
function ratings() { try { return JSON.parse(localStorage.getItem(RATE) || '{}') || {}; } catch (e) { return {}; } }
function rate(key, v, extra) { const r = ratings(); if (v == null) delete r[key]; else r[key] = Object.assign({ v, d: day() }, extra || {}); try { localStorage.setItem(RATE, JSON.stringify(r)); } catch (e) {} }
const rating = key => ratings()[key] || null;

// ---------- Starlink: Sicht nach Norden ----------
// In Mitteleuropa schaut die Schüssel nach Norden; Gelände oder Bäume höher als etwa 25° stören dort.
const AZ = []; for (let a = 0; a < 360; a += 15) AZ.push(a);
const DS = [120, 250, 500, 1000, 2000, 4000, 7000];
const inNorth = az => az >= 300 || az <= 60;
async function elev(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i += 100) {
    const p = pts.slice(i, i + 100);
    const u = 'https://api.open-meteo.com/v1/elevation?latitude=' + p.map(x => x[0].toFixed(5)).join(',') + '&longitude=' + p.map(x => x[1].toFixed(5)).join(',');
    const r = await fetch(u); if (!r.ok) throw new Error('Höhendaten: HTTP ' + r.status);
    const j = await r.json(); if (!j.elevation) throw new Error('keine Höhendaten'); out.push(...j.elevation);
  }
  return out;
}
async function nearObstacles(lat, lon) {
  const ql = `[out:json][timeout:15];(way(around:45,${lat},${lon})[natural~"^(wood|tree_row|scrub)$"];way(around:45,${lat},${lon})[landuse=forest];node(around:25,${lat},${lon})[natural=tree];way(around:35,${lat},${lon})[building];);out center tags 80;`;
  const urls = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  for (const u of urls) {
    try {
      const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) continue; const j = await r.json();
      return (j.elements || []).map(e => {
        const ll = e.type === 'node' ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null; if (!ll) return null;
        const t = e.tags || {}, kind = t.building ? 'Gebäude' : t.natural === 'tree' ? 'Baum' : t.natural === 'tree_row' ? 'Baumreihe' : t.natural === 'scrub' ? 'Gebüsch' : 'Wald';
        return { kind, d: dist([lat, lon], ll), az: brg([lat, lon], ll) };
      }).filter(Boolean);
    } catch (e) {}
  }
  return null;
}
async function sky(lat, lon) {
  const P = [lat, lon], pts = [P];
  AZ.forEach(a => DS.forEach(d => pts.push(dest(P, a, d))));
  const [h, obs] = await Promise.all([elev(pts), nearObstacles(lat, lon).catch(() => null)]);
  const h0 = h[0] + 1.8;   // Schüssel etwa auf Dachhöhe
  const hor = AZ.map((a, i) => { let m = 0; DS.forEach((d, k) => { const z = h[1 + i * DS.length + k]; if (z == null) return; const drop = d * d / 12742000; m = Math.max(m, Math.atan2(z - drop - h0, d) / R); }); return Math.round(m * 10) / 10; });
  const north = Math.max(...AZ.map((a, i) => inNorth(a) ? hor[i] : 0));
  const near = (obs || []).filter(o => inNorth(o.az) && o.d < (o.kind === 'Gebäude' ? 35 : 45)).sort((a, b) => a.d - b.d);
  const lv = north > 25 ? 2 : (north > 15 || near.some(o => o.d < 25)) ? 1 : near.length ? 1 : 0;
  return { hor, az: AZ, north, near, obsKnown: !!obs, level: lv, text: ['Gute Sicht nach Norden', 'Sicht nach Norden eingeschränkt', 'Starlink wohl gestört'][lv], elev: Math.round(h[0]) };
}
// kleine Rundum-Grafik: Norden oben, Gelände als Schatten, Starlink-Bereich hervorgehoben
function skySvg(s, size) {
  size = size || 180; const c = size / 2, r = c - 14;
  const pt = (az, el) => { const rr = r * (1 - Math.min(90, Math.max(0, el)) / 90); return [c + rr * Math.sin(az * R), c - rr * Math.cos(az * R)]; };
  const ring = el => `<circle cx="${c}" cy="${c}" r="${(r * (1 - el / 90)).toFixed(1)}" fill="none" stroke="#9AD4FF" stroke-width="1" stroke-dasharray="3 3"/>`;
  const outer = s.az.map(a => pt(a, 0)), inner = s.az.map((a, i) => pt(a, s.hor[i]));
  const terr = 'M' + outer.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z M' + inner.slice().reverse().map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z';
  const sec = (() => { const a0 = 300, a1 = 420, o = [], i = []; for (let a = a0; a <= a1; a += 10) { o.push(pt(a % 360, 0)); i.push(pt(a % 360, 25)); }
    return 'M' + o.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'L' + i.reverse().map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z'; })();
  const dots = (s.near || []).slice(0, 8).map(o => { const p = pt(o.az, Math.max(30, 70 - o.d)); return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" fill="${o.kind === 'Gebäude' ? '#7d8b96' : '#2e7d32'}"/>`; }).join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Horizont rundum, Norden oben">
    <circle cx="${c}" cy="${c}" r="${r}" fill="#EAF5FF" stroke="#4DB0FA" stroke-width="2"/>
    <path d="${sec}" fill="rgba(31,127,219,.14)" stroke="#1F7FDB" stroke-width="1"/>
    ${ring(25)}${ring(60)}
    <path d="${terr}" fill="rgba(120,90,50,.45)" fill-rule="evenodd"/>${dots}
    <text x="${c}" y="11" text-anchor="middle" font-size="11" font-weight="800" fill="#155DA6">N</text>
    <text x="${size - 6}" y="${c + 4}" text-anchor="end" font-size="10" fill="#5a7895">O</text>
    <text x="${c}" y="${size - 2}" text-anchor="middle" font-size="10" fill="#5a7895">S</text>
    <text x="6" y="${c + 4}" font-size="10" fill="#5a7895">W</text></svg>`;
}

window.Netz = { can, now, label, sample, near, cells, geojson, count, clear, rate, rating, sky, skySvg, LVL, COL, TECHN, _t: { cellKey, dest } };
})();
