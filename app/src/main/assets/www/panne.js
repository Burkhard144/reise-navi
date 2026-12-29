/* Panne – Pannen-Zettel und Hilfe in der Nähe
   Gemeinsam genutzt von der Reise-Navi und der Camper App (dort als navi/panne.js).
   Panne.locate(lat, lon, {heading, acc}) → wo stehe ich: Straße, Autobahn, Fahrtrichtung, Kilometer, Anschlussstellen, Adresse
   Panne.help(lat, lon) → Abschleppdienste, LKW- und Wohnmobil-Werkstätten, Autowerkstätten mit Telefon (OpenStreetMap)
   Panne.vehicle() → Fahrzeugdaten aus den Navi-Einstellungen
   Panne.note(info, veh, extra) → Text des Pannen-Zettels
   Panne.share(text) / smsUrl / waUrl → weitergeben */
(function () {
'use strict';
const OVP = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const PHOTON = 'https://photon.komoot.io';
// Pannendienste – Quellen: adac.de und ace.de (Dezember 2026)
const CLUBS = [
  ['ADAC Pannenhilfe Deutschland', '089 20 20 40 00'],
  ['ADAC Pannenhilfe aus dem Ausland', '+49 89 22 22 22'],
  ['ACE Euro-Notruf', '+49 711 530 34 35 36']];
const TIPS = [
  'Warnblinker an, Warnweste anziehen und alle über die rechte Seite aussteigen lassen.',
  'Hinter die Schutzplanke gehen und dort warten – nicht vor oder neben dem Fahrzeug.',
  'Warndreieck aufgeklappt vor dir hertragen: auf der Autobahn mindestens 150 m (etwa vier Leitpfosten, sie stehen alle 50 m), auf der Landstraße etwa 100 m.',
  'Kilometer stehen auf der Autobahn alle 500 m auf blauen Tafeln am Rand. Notrufsäulen gibt es etwa alle 2 km, die kleinen schwarzen Pfeile auf den Leitpfosten zeigen zur nächsten.',
  'Beim Anruf Fahrtrichtung, Autobahn, Kilometer, Kennzeichen und die Maße des Fahrzeugs nennen – alles steht im Pannen-Zettel.'];

const R = Math.PI / 180;
const dist = (a, b) => { const dLa = (b[0] - a[0]) * R, dLo = (b[1] - a[1]) * R, x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(b[0] * R) * Math.sin(dLo / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(x)); };
const brg = (a, b) => { const y = Math.sin((b[1] - a[1]) * R) * Math.cos(b[0] * R), x = Math.cos(a[0] * R) * Math.sin(b[0] * R) - Math.sin(a[0] * R) * Math.cos(b[0] * R) * Math.cos((b[1] - a[1]) * R); return (Math.atan2(y, x) / R + 360) % 360; };
const adiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
// Abstand Punkt–Strecke in Metern (lokal eben), dazu Anteil t entlang der Strecke
function segDist(p, a, b) {
  const k = Math.cos(p[0] * R), ax = (a[1] - p[1]) * k, ay = a[0] - p[0], bx = (b[1] - p[1]) * k, by = b[0] - p[0];
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? -(ax * dx + ay * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx, y = ay + t * dy; return { d: Math.sqrt(x * x + y * y) * 111320, t };
}

async function ov(ql, ms) {
  let last = null;
  for (const u of OVP) {
    const c = typeof AbortController === 'function' ? new AbortController() : null, tm = c ? setTimeout(() => c.abort(), ms || 25000) : 0;
    try {
      const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: c ? c.signal : undefined });
      if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.elements)) return j; }
      last = new Error('HTTP ' + r.status);
    } catch (e) { last = e; } finally { clearTimeout(tm); }
  }
  throw last || new Error('Kartendaten-Server nicht erreichbar');
}
async function revGeo(lat, lon) {
  const r = await fetch(`${PHOTON}/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&lang=de`);
  const j = await r.json(), a = j.features && j.features[0] && j.features[0].properties; if (!a) return null;
  const street = [a.street, a.housenumber].filter(Boolean).join(' ');
  return { street, city: a.city || a.town || a.village || a.district || a.county || '', postcode: a.postcode || '', country: a.country || '', cc: (a.countrycode || '').toUpperCase(),
    text: [street || (a.type !== 'city' ? a.name : ''), [a.postcode, a.city || a.district || a.county].filter(Boolean).join(' ')].filter(Boolean).join(', ') };
}
const fmtKm = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n.toLocaleString(I18N.loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : String(v); };
const fmtD = m => m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toLocaleString(I18N.loc, { maximumFractionDigits: 1 }) + ' km';
function jLabel(t) {
  const n = t.name || '', ref = t.ref || '';
  if (/kreuz|dreieck|\bAK\b|\bAD\b/i.test(n)) return n;
  return (ref ? 'AS ' + ref + ' ' : 'Anschlussstelle ') + n;
}

// ---------- Wo stehe ich? ----------
async function locate(lat, lon, o) {
  o = o || {};
  const P = [lat, lon];
  const ql = `[out:json][timeout:20];
way(around:120,${lat},${lon})[highway~"^(motorway|motorway_link|trunk|trunk_link|primary|secondary|tertiary)$"];out tags geom;
node(around:2500,${lat},${lon})[highway=milestone];out;
node(around:25000,${lat},${lon})[highway=motorway_junction];out;`;
  const [j, addr] = await Promise.all([ov(ql).catch(() => ({ elements: [] })), revGeo(lat, lon).catch(() => null)]);
  const out = { lat, lon, acc: o.acc || null, t: Date.now(), addr, road: null, dir: null, ahead: null, behind: null, near: [], km: null };
  // nächste Straße
  let best = null;
  j.elements.filter(e => e.type === 'way' && e.geometry).forEach(w => {
    const g = w.geometry;
    for (let i = 1; i < g.length; i++) {
      const s = segDist(P, [g[i - 1].lat, g[i - 1].lon], [g[i].lat, g[i].lon]);
      const pen = /_link$/.test(w.tags.highway) ? 15 : 0;   // Auffahrt nur, wenn deutlich näher
      if (!best || s.d + pen < best.d + best.pen) best = { d: s.d, pen, w, a: [g[i - 1].lat, g[i - 1].lon], b: [g[i].lat, g[i].lon] };
    }
  });
  if (best && best.d < 80) {
    const t = best.w.tags, mw = t.highway === 'motorway' || /^A\s?\d/.test(t.ref || '');
    out.road = { ref: (t.ref || '').split(';')[0], name: t.name || '', hw: t.highway, motorway: mw, d: best.d };
    const oneway = t.oneway === 'yes' || t.highway === 'motorway' || t.junction === 'roundabout';
    let h = o.heading != null && isFinite(o.heading) ? o.heading : null;
    const segB = brg(best.a, best.b);
    if (h != null && oneway) h = segB;                       // auf der Richtungsfahrbahn stimmt die Linie genauer
    else if (h != null) h = adiff(h, segB) < 90 ? segB : (segB + 180) % 360;
    else if (oneway) h = segB;
    out.dir = h;
  }
  // Anschlussstellen voraus und dahinter
  const js = j.elements.filter(e => e.type === 'node' && e.tags && e.tags.highway === 'motorway_junction' && (e.tags.name || e.tags.ref))
    .map(e => ({ t: e.tags, ll: [e.lat, e.lon], d: dist(P, [e.lat, e.lon]), b: brg(P, [e.lat, e.lon]) }))
    .filter(x => x.d > 60);
  if (out.road && out.road.motorway && js.length) {
    if (out.dir != null) {
      const ah = js.filter(x => adiff(x.b, out.dir) < 45).sort((a, b) => a.d - b.d)[0];
      const be = js.filter(x => adiff(x.b, out.dir) > 135).sort((a, b) => a.d - b.d)[0];
      if (ah) out.ahead = { label: jLabel(ah.t), name: ah.t.name || '', d: ah.d };
      if (be) out.behind = { label: jLabel(be.t), name: be.t.name || '', d: be.d };
    } else out.near = js.sort((a, b) => a.d - b.d).slice(0, 2).map(x => ({ label: jLabel(x.t), d: x.d }));
  }
  // Kilometer: nächster Kilometerstein an derselben Straße
  if (out.road) {
    const ms = j.elements.filter(e => e.type === 'node' && e.tags && e.tags.highway === 'milestone' && (e.tags.distance || e.tags.pk))
      .map(e => ({ v: e.tags.distance || e.tags.pk, d: dist(P, [e.lat, e.lon]) })).sort((a, b) => a.d - b.d);
    if (ms[0] && ms[0].d < 1500) out.km = { v: fmtKm(ms[0].v), d: ms[0].d };
  }
  return out;
}
function whereText(i) {
  const parts = [];
  if (i.road) {
    const rn = i.road.ref || i.road.name || 'Straße';
    parts.push(i.road.motorway ? rn.replace(/^A(\d)/, 'A $1') : (i.road.ref && i.road.name ? i.road.ref + ' ' + i.road.name : rn));
    if (i.ahead) parts.push('Fahrtrichtung ' + (i.ahead.name || i.ahead.label));
    if (i.behind && i.ahead) parts.push('zwischen ' + i.behind.label + ' und ' + i.ahead.label);
    else if (i.ahead) parts.push('vor ' + i.ahead.label + ' (' + fmtD(i.ahead.d) + ')');
    else if (i.near && i.near.length) parts.push('nahe ' + i.near.map(n => n.label + ' (' + fmtD(n.d) + ')').join(' und '));
    if (i.km) parts.push((i.km.d < 300 ? 'bei km ' : 'ungefähr km ') + i.km.v);
  }
  return parts.join(' · ');
}

// ---------- Hilfe in der Nähe ----------
const KIND = [['towing', 'Abschleppdienst'], ['truck', 'LKW-Werkstatt'], ['caravan', 'Wohnmobil-Händler/-Werkstatt'], ['car', 'Autowerkstatt']];
async function help(lat, lon) {
  const A = `around:40000,${lat},${lon}`, B = `around:12000,${lat},${lon}`, rx = 'Abschlepp|Pannenhilfe|Pannendienst|Bergung|Bergedienst';
  const ql = `[out:json][timeout:25];
(
 nwr(${A})[shop=truck_repair];
 nwr(${A})[shop=car_repair][~"^(hgv|truck|service:vehicle:truck|service:vehicle:hgv|service:vehicle:motorhome|service:vehicle:caravan|service:vehicle:towing)$"~"^yes$"];
 nwr(${A})["service:vehicle:towing"="yes"];
 nwr(${A})[shop][name~"${rx}",i];
 nwr(${A})[office][name~"${rx}",i];
 nwr(${A})[craft][name~"${rx}",i];
 nwr(${A})[shop=caravan];
 nwr(${B})[shop=car_repair];
);
out center tags 150;`;
  const j = await ov(ql, 30000), seen = new Set(), P = [lat, lon];
  const rows = j.elements.map(e => {
    const t = e.tags || {}, ll = e.type === 'node' ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null; if (!ll || !t.name) return null;
    const s = (t.name + ' ' + (t.description || '')).toLowerCase();
    const kind = new RegExp(rx, 'i').test(t.name) || t['service:vehicle:towing'] === 'yes' ? 'towing'
      : t.shop === 'truck_repair' || ['hgv', 'truck', 'service:vehicle:truck', 'service:vehicle:hgv'].some(k => t[k] === 'yes') ? 'truck'
      : t.shop === 'caravan' || t['service:vehicle:motorhome'] === 'yes' || t['service:vehicle:caravan'] === 'yes' || /wohnmobil|caravan|reisemobil/.test(s) ? 'caravan' : 'car';
    const phone = (t.phone || t['contact:phone'] || t['contact:mobile'] || t.mobile || '').split(';')[0].trim();
    return { kind, label: KIND.find(k => k[0] === kind)[1], name: t.name, phone, lat: ll[0], lon: ll[1], d: dist(P, ll),
      hours: t.opening_hours === '24/7' ? 'rund um die Uhr' : (t.opening_hours || ''), h24: t.opening_hours === '24/7',
      web: t.website || t['contact:website'] || '', place: t['addr:city'] || '' };
  }).filter(Boolean).filter(r => { const k = r.name + '|' + Math.round(r.lat * 1000); if (seen.has(k)) return false; seen.add(k); return true; });
  const order = KIND.map(k => k[0]);
  const out = [];
  order.forEach(k => rows.filter(r => r.kind === k).sort((a, b) => (b.phone ? 1 : 0) - (a.phone ? 1 : 0) || a.d - b.d).slice(0, k === 'car' ? 4 : 6)
    .sort((a, b) => a.d - b.d).forEach(r => out.push(r)));
  return out;
}

// ---------- Fahrzeug und Zettel ----------
function vehicle() {
  let s = {}; try { s = JSON.parse(localStorage.getItem('navSettings') || '{}') || {}; } catch (e) {}
  const v = (Array.isArray(s.vehicles) && (s.vehicles.find(x => x.id === s.veh) || s.vehicles[0])) || s;
  const car = s.profile === 'car';
  return { car, name: car ? 'PKW' : (v.name || s.name || 'Wohnmobil'), height: car ? null : +v.height || null, width: car ? null : +v.width || null,
    length: car ? null : +v.length || null, weight: car ? null : +v.weight || null };
}
const m2 = v => (+v).toLocaleString(I18N.loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m';
const t1 = v => (+v).toLocaleString(I18N.loc, { maximumFractionDigits: 1 }) + ' t';
function note(i, veh, x) {
  x = x || {}; veh = veh || vehicle();
  const L = [];
  const when = new Date(i && i.t || Date.now()).toLocaleString(I18N.loc, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  L.push('PANNE – bitte um Hilfe');
  L.push('Zeit: ' + when + ' Uhr');
  if (i) {
    const w = whereText(i); if (w) L.push('Ort: ' + w);
    if (i.addr && i.addr.text) L.push('Nähe: ' + i.addr.text + (i.addr.cc && i.addr.cc !== 'DE' ? ' (' + (i.addr.country || i.addr.cc) + ')' : ''));
    L.push('GPS: ' + i.lat.toFixed(5) + ', ' + i.lon.toFixed(5) + (i.acc ? ' (± ' + Math.round(i.acc) + ' m)' : ''));
    L.push('Karte: https://www.openstreetmap.org/?mlat=' + i.lat.toFixed(5) + '&mlon=' + i.lon.toFixed(5) + '#map=17/' + i.lat.toFixed(5) + '/' + i.lon.toFixed(5));
  }
  if (veh.car) L.push('Fahrzeug: PKW');
  else {
    const d = [veh.length && 'Länge ' + m2(veh.length), veh.width && 'Breite ' + m2(veh.width), veh.height && 'Höhe ' + m2(veh.height), veh.weight && 'Gewicht ' + t1(veh.weight)].filter(Boolean);
    L.push('Fahrzeug: Wohnmobil' + (veh.name && !/^(mein )?wohnmobil$/i.test(veh.name) ? ' ' + veh.name : '') + (d.length ? ' – ' + d.join(' · ') : ''));
    if (veh.weight > 3.5) L.push('Wichtig: über 3,5 t – zum Abschleppen ist ein LKW-Abschleppwagen nötig');
  }
  if (x.plate) L.push('Kennzeichen: ' + x.plate);
  const ppl = [x.people ? x.people + ' Person' + (+x.people === 1 ? '' : 'en') + ' an Bord' : '', x.dog ? 'Hund an Bord' : ''].filter(Boolean).join(' · ');
  if (ppl) L.push(ppl);
  if (x.what) L.push('Was ist los: ' + x.what);
  if (x.phone) L.push('Rückruf: ' + x.phone);
  return L.map(l => window.I18N ? I18N.t(l) : l).join('\n');   // in der Sprache der App
}
function share(text, title) {
  try { if (window.AndroidBridge && AndroidBridge.shareText) { AndroidBridge.shareText(text, title || 'Pannen-Zettel'); return 'android'; } } catch (e) {}
  try { if (window.CamperBridge && CamperBridge.shareText) { CamperBridge.shareText(text, title || 'Pannen-Zettel'); return 'android'; } } catch (e) {}
  if (navigator.share) { navigator.share({ title: title || 'Pannen-Zettel', text }).catch(() => {}); return 'web'; }
  return copy(text) ? 'copy' : '';
}
function copy(text) {
  try { if (window.AndroidBridge && AndroidBridge.copyText) { AndroidBridge.copyText(text); return true; } } catch (e) {}
  try { if (navigator.clipboard) { navigator.clipboard.writeText(text); return true; } } catch (e) {}
  try { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } catch (e) { return false; }
}
const smsUrl = text => 'sms:?&body=' + encodeURIComponent(text);
const waUrl = text => 'https://wa.me/?text=' + encodeURIComponent(text);
const telHref = n => 'tel:' + String(n).replace(/[^\d+]/g, '');
const EXTRA = 'panne.v1';
function extra() { try { return JSON.parse(localStorage.getItem(EXTRA) || '{}') || {}; } catch (e) { return {}; } }
function saveExtra(x) { try { localStorage.setItem(EXTRA, JSON.stringify(x)); } catch (e) {} }

window.Panne = { locate, help, vehicle, note, whereText, share, copy, smsUrl, waUrl, telHref, extra, saveExtra, CLUBS, TIPS, fmtD,
  _t: { segDist, brg, adiff, jLabel } };
})();
