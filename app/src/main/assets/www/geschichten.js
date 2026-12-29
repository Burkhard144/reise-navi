/* Ortsgeschichten – kurze Geschichten zu einem Ort aus freien Quellen, zum Lesen und Vorlesen.
   Reiseführer: Wikivoyage (CC BY-SA 4.0) · Geschichte und Sehenswertes: Wikipedia (CC BY-SA 4.0)
   Sagen: Wikisource (alte, freie Texte) · „Wussten Sie schon?“: Wikidata (CC0)
   Die Texte sind Auszüge (gekürzt), Quelle und Link stehen immer dabei.
   Gemeinsam genutzt von der Reise-Navi und der Camper App (dort als navi/geschichten.js).
   window.Ortsgeschichten = { load(lat, lon, opt) → Promise<{place, items}>, player(opt) → Vorleser } */
(function () {
'use strict';
// Sprache der App (i18n.js)
const LG = window.I18N ? I18N.code : 'de', WL = window.I18N ? I18N.wp : 'de', T = s => window.I18N ? I18N.t(s) : s;
const VL = ['de', 'en', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ru', 'sv', 'fi'].includes(WL) ? WL : null;   // ohne Wikivoyage in dieser Sprache: kein Reiseführer-Text
const HIST = { de: '#Geschichte', en: '#History', fr: '#Histoire', it: '#Storia', nl: '#Geschiedenis', da: '#Historie', sv: '#Historia', no: '#Historie', es: '#Historia', pt: '#História', fi: '#Historia', hr: '#Povijest', pl: '#Historia', cs: '#Historie', ru: '#История' };
const Q = 'format=json&formatversion=2&origin=*&';
const WP = `https://${WL}.wikipedia.org/w/api.php?` + Q, WV = `https://${VL}.wikivoyage.org/w/api.php?` + Q,
      WS = 'https://de.wikisource.org/w/api.php?' + Q, WD = 'https://www.wikidata.org/w/api.php?' + Q,
      SPARQL = 'https://query.wikidata.org/sparql?format=json&query=';
const SRC = { wp: 'Wikipedia · CC BY-SA 4.0', wv: 'Wikivoyage · CC BY-SA 4.0', ws: 'Wikisource · freier Text', wd: 'Wikidata · CC0' };
const enc = encodeURIComponent;

function J(url, ms) {
  const c = typeof AbortController === 'function' ? new AbortController() : null;
  const t = c ? setTimeout(() => c.abort(), ms || 12000) : 0;
  return fetch(url, c ? { signal: c.signal } : {}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .finally(() => clearTimeout(t));
}
function dist(a, b) {   // [lat, lon]
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(x));
}

// ---------- Text aufbereiten ----------
function clean(t) {
  return String(t || '')
    .replace(/\[[^\]]{0,80}\]/g, '')                       // Lautschrift, Fußnoten, Seitenzahlen
    .replace(/\(([^()]{38,})\)/g, '')                       // lange Klammern (Lebensdaten, Namensformen)
    .replace(/\(\s*(?:anhören|IPA|lat\.|lateinisch|mundartlich|moselfränkisch|platt)[^()]*\)/gi, '')
    .replace(/\(\s*[,;:]?\s*\)/g, '')
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1 ' + (LG === 'de' ? 'bis' : T('bis')) + ' $2')
    .replace(/\s+([,.;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}
const ABBR = /(?:^|[\s(])(?:[A-Za-zÄÖÜäöü]|bzw|ca|St|Nr|Jh|Jhd|Jhdt|Chr|vgl|usw|etc|bspw|evtl|ggf|inkl|sog|Dr|Prof|hl|Hl|Bd|Abs|Mio|Mrd|Str|geb|gest|ehem|ev|kath|röm|dt|lat|Gem|Lkr|Kr|Bez|Pfr|Frhr|Gf|Hzg|Kfst|Kg|Mt|Joh|Ztr|Tsd|Jahrh)\.$/;
function sentences(t) {
  const out = [], re = /[.!?…]["“”»)]?(\s+)/g; let start = 0, m;
  while ((m = re.exec(t))) {
    const end = m.index + m[0].length - m[1].length, next = t.charAt(re.lastIndex);
    if (!/[A-ZÄÖÜ0-9„"(»]/.test(next)) continue;
    const s = t.slice(start, end);
    if (/(^|[^\d])\d{1,2}\.$/.test(s) || ABBR.test(s.slice(-12))) continue;
    out.push(s.trim()); start = re.lastIndex;
  }
  const rest = t.slice(start).trim(); if (rest) out.push(rest);
  return out.filter(Boolean);
}
// die ersten Sätze, höchstens maxS Sätze bzw. etwa maxC Zeichen
function pick(t, maxS, maxC) {
  const s = sentences(clean(t)); let out = '';
  for (const x of s) { if (out && (out.length + x.length > maxC)) break; out += (out ? ' ' : '') + x; if (--maxS <= 0) break; }
  return out;
}
function sectionsOf(txt) {   // Klartext mit „== Überschrift ==“
  const re = /^(={2,6})\s*(.+?)\s*\1\s*$/gm, secs = []; let m, last = 0, cur = { lvl: 1, h: '' };
  while ((m = re.exec(txt))) { cur.body = txt.slice(last, m.index); secs.push(cur); cur = { lvl: m[1].length, h: m[2] }; last = re.lastIndex; }
  cur.body = txt.slice(last); secs.push(cur); return secs;
}
function sectionText(secs, rx) {
  const i = secs.findIndex(s => s.lvl === 2 && rx.test(s.h)); if (i < 0) return '';
  let out = secs[i].body; for (let k = i + 1; k < secs.length && secs[k].lvl > 2; k++) out += '\n' + secs[k].body;
  return out;
}
const paras = t => String(t || '').split(/\n+/).map(s => s.trim()).filter(s => s.length > 50 && /[.!?]$/.test(s)).join(' ');
const shortName = t => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
const year = v => { const m = /^(-?)0*(\d{1,4})-/.exec(String(v || '')); return m ? (m[1] ? m[2] + ' ' + T('v. Chr.') : m[2]) : ''; };

// ---------- was in der Nähe interessant ist ----------
const KW = /(linna|linnoitus|kirkko|katedraali|kappeli|luostari|torni|silta|mylly|majakka|vesiputous|luola|vanha kaupunki|raatihuone|rauniot|dvorac|utvrda|tvrđava|samostan|katedrala|crkva|kapela|bazilika|toranj|\bkula\b|\bmost\b|\bmlin|svjetionik|\bslap\b|špilja|pećina|stari grad|vijećnica|ruševine|muzej|zamek|twierdza|forteca|klasztor|opactwo|katedra|kościół|kaplica|bazylika|wieża|młyn|latarnia|wodospad|jaskinia|stare miasto|\brynek|ratusz|ruiny|muzeum|pałac|\bdwór|\bhrad\b|zámek|pevnost|klášter|opatství|katedrála|kostel|kaple|věž|mlýn|maják|vodopád|jeskyně|staré město|náměstí|radnice|zřícenina|palác|замок|крепост|монастыр|аббатств|собор|церков|часовн|базилик|башн|мост|мельниц|маяк|водопад|пещер|старый город|ратуш|руины|музе|дворец|усадьб|кремл|slott|fästning|festning|kloster|domkyrka|kyrka|stavkirke|kapell|\bbro\b|\bbru\b|kvarn|\bfyr\b|grotta|grotte|vattenfall|\bfoss|gamla stan|gamlebyen|castillo|alcázar|fortaleza|abadía|monasterio|catedral|iglesia|capilla|basílica|puente|molino|cueva|casco antiguo|ayuntamiento|ruinas|castelo|mosteiro|abadia|igreja|capela|museu|moinho|farol|gruta|centro histórico|câmara municipal|ruínas|château|forteresse|abbaye|cathédrale|église|chapelle|basilique|\btour\b|\bpont\b|musée|moulin|phare|grotte|cascade|gorges|vieille ville|hôtel de ville|ruines|castello|rocca|fortezza|abbazia|monastero|cattedrale|duomo|chiesa|cappella|torre|ponte|museo|mulino|faro|grotta|cascata|centro storico|municipio|rovine|kasteel|burcht|vesting|abdij|klooster|kathedraal|\bkerk|kapel|toren|\bbrug|\bmolen|vuurtoren|waterval|stadhuis|ruïne|\bslot\b|\bborg\b|fæstning|domkirke|kirke|tårn|mølle|fyrtårn|vandfald|rådhus|castle|palace|ruins?\b|fortress|\bfort\b|roman|abbey|monastery|priory|cathedral|minster|church|chapel|basilica|synagogue|tower|\bgate\b|city wall|town wall|bridge|viaduct|monument|memorial|windmill|watermill|\bmill\b|old town|market square|town hall|museum|half-timbered|villa|manor|hillfort|barrow|viewpoint|waterfall|gorge|canyon|\bcaves?\b|vineyard|lighthouse|\block\b|\bmine\b|saltworks|Burg|Schloss|Ruine|Festung|Kastell|Römer|römisch|Kloster|Abtei|Dom\b|Münster|Kirche|Kapelle|Basilika|Stift\b|Wallfahrt|Synagoge|Turm|Tor\b|Stadtmauer|Brücke|Viadukt|Denkmal|Mühle|Altstadt|Marktplatz|Rathaus|Museum|Fachwerk|Palast|Villa|Gutshof|Ringwall|Hügelgrab|Aussicht|Felsen|Wasserfall|Klamm|Schlucht|Höhle|Weinlage|Weinberg|Leuchtturm|Schleuse|Bergwerk|Grube|Saline|Hammer)/i;
const BAD = /(rautatieasema|moottoritie|koulu\b|yritys|sairaala|luettelo|lentoasema|lentokenttä|kolodvor|autocesta|škola|tvrtka|poduzeće|bolnica|popis\b|zračna luka|stacja kolejowa|dworzec|autostrada|szkoła|przedsiębiorstwo|szpital|port lotniczy|lotnisko|železniční stanice|nádraží|dálnice|společnost|nemocnice|seznam\b|letiště|железнодорожн|вокзал|станция|автомагистрал|шоссе|школа|компани|предприяти|больниц|стадион|список|аэропорт|järnvägsstation|jernbanestasjon|estación|estação|motorväg|motorvei|autopista|autovía|autoestrada|skola|escuela|escola|företag|empresa|sjukhus|sykehus|stadion|estadio|estádio|lista över|lista de|flygplats|lufthavn|aeropuerto|aeroporto|gare\b|stazione|ferrovia|autoroute|autostrada|snelweg|motorvej|école|scuola|skole|entreprise|azienda|bedrijf|virksomhed|hôpital|ospedale|ziekenhuis|sygehus|stade\b|stadio|liste des|elenco|lijst van|liste over|railway station|train station|railway line|motorway|\bschool|university|company|constituency|list of|nature reserve|airport|transmitter|power station|hospital|stadium|\bhotel|restaurant|Bahnhof|Haltepunkt|Bahnstrecke|Bahnlinie|Straße\b|Autobahn|Bundesstraße|Landesstraße|Kreisstraße|Schule|Gymnasium|Hochschule|Unternehmen|Firma|Verein|Wahlkreis|Verbandsgemeinde|Landkreis|Kreis\b|Liste|Fluss|Bach\b|Naturschutzgebiet|Landschaftsschutz|FFH|Vogelschutz|Flugplatz|Sendeanlage|Sender\b|Kraftwerk|Gewerbegebiet|Stolperstein|Krankenhaus|Klinik|Sportplatz|Stadion|Hotel|Restaurant|Supermarkt|Tankstelle|Haltestelle|Pfarrei|Dekanat|Bistum|Gemarkung|Wüstung|Bushaltestelle|Fußballverein|Sportverein|Fernsehturm|Brauerei|Weingut)/i;
const PLACE_OK = /(?:город|село|деревн|посёлок|поселок|станиц|коммуна|община)|\b(kaupunki|kunta|kylä|taajama|grad|općina|opcina|naselje|selo|miasto|gmina|wieś|wies|město|mesto|obec|vesnice|městys|tätort|småort|kommun|köping|tettsted|ciudad|pueblo|municipio|localidad|cidade|vila|aldeia|município|freguesia|ville|bourg|comune|città|paese|gemeente|plaats|stad|dorp|kommune|landsby|købstad|town|city|village|municipality|commune|market town|spa town|Stadt|Gemeinde|Ortsgemeinde|Marktgemeinde|Markt|Dorf|Kleinstadt|Großstadt|Kurort|Hansestadt|Kreisstadt)\b/i;
const PLACE_SUB = /(kaupunginosa|gradska četvrt|četvrt|zaselak|dzielnica|część miasta|osiedle|przysiółek|osada|část obce|městská část|čtvrť|район|часть города|микрорайон|квартал|хутор|stadsdel|barrio|pedanía|bairro|quartier|hameau|lieu-dit|frazione|quartiere|località|wijk|buurtschap|gehucht|bydel|district of|quarter of|neighbou?rhood|borough of|suburb|hamlet|Ortsteil|Stadtteil|Ortsbezirk|Ortschaft|Weiler|Stadtbezirk)/i;
function iconOf(s) {
  if (/Burg|Schloss|Ruine|Festung|Kastell|Palast|Ringwall|Stadtmauer|Tor\b/i.test(s)) return 'castle';
  if (/Kirche|Kloster|Abtei|Dom\b|Münster|Kapelle|Basilika|Stift\b|Wallfahrt|Synagoge/i.test(s)) return 'church';
  if (/Museum/i.test(s)) return 'museum';
  if (/Felsen|Aussicht|Wasserfall|Klamm|Schlucht|Höhle|Weinlage|Weinberg/i.test(s)) return 'landscape';
  if (/Brücke|Viadukt|Schleuse|Mühle|Bergwerk|Grube|Saline|Hammer|Leuchtturm/i.test(s)) return 'build';
  return 'monument';
}

async function nearbyPages(lat, lon) {
  const j = await J(WP + `action=query&generator=geosearch&ggscoord=${lat.toFixed(5)}%7C${lon.toFixed(5)}&ggsradius=10000&ggslimit=60` +
    '&prop=coordinates%7Cdescription%7Cpageprops&coprop=type%7Cdim&colimit=max&ppprop=wikibase_item');
  return ((j.query && j.query.pages) || []).filter(p => p.coordinates && p.coordinates[0]).map(p => {
    const c = p.coordinates[0];
    return { title: p.title, desc: p.description || '', type: c.type || '', ll: [c.lat, c.lon], q: p.pageprops && p.pageprops.wikibase_item, d: dist([lat, lon], [c.lat, c.lon]) };
  });
}
const PLACE_DESC = /^(?:\S+\s)?(?:город|коммуна|село|деревня|посёлок|поселок|населённый пункт|населенный пункт|община)|^(?:\S+\s)?(kaupunki|kunta|kylä|taajama|grad|općina|opcina|naselje|selo|miasto|gmina|wieś|wies|město|mesto|obec|vesnice|městys|tätort|småort|ort i|stad i|tettsted|ciudad|municipio|localidad|pueblo|cidade|município|vila|freguesia|aldeia|ville|comune|città|paese|gemeente|plaats|stad|dorp|kommune|by i|landsby|købstad|town|city|village|municipality|commune|Stadt|Gemeinde|Ortsgemeinde|Marktgemeinde|Markt|Dorf|Kleinstadt|Großstadt|Kurort|Hansestadt|Kreisstadt)\b/i;
function chooseTown(pages) {
  let c = pages.filter(p => p.type === 'city' && p.d < 9000 && !BAD.test(p.title)).sort((a, b) => a.d - b.d);
  // ohne Ortsangabe in den Koordinaten: nach der Kurzbeschreibung („Stadt im Landkreis …“)
  if (!c.length) c = pages.filter(p => p.d < 9000 && PLACE_DESC.test(p.desc) && !PLACE_SUB.test(p.desc) && !BAD.test(p.title)).sort((a, b) => a.d - b.d);
  if (!c.length) return null;
  const near = c.filter(p => p.d <= c[0].d + 2500).slice(0, 4);
  return near.find(p => PLACE_OK.test(p.desc) && !PLACE_SUB.test(p.desc)) || c[0];
}

// ---------- Quellen ----------
async function wpExtracts(titles, intro) {
  if (!titles.length) return {};
  const j = await J(WP + 'action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1' + (intro ? '&exintro=1&exlimit=20' : '') +
    '&titles=' + titles.map(enc).join('%7C'));
  const out = {}, red = {};
  ((j.query && j.query.redirects) || []).forEach(r => { red[r.to] = r.from; });
  ((j.query && j.query.pages) || []).forEach(p => { if (p.extract) { out[p.title] = p.extract; if (red[p.title]) out[red[p.title]] = p.extract; } });
  return out;
}
async function voyage(q) {
  let title = null; if (!VL) return null;
  if (q) { try { const j = await J(WD + `action=wbgetentities&ids=${q}&props=sitelinks&sitefilter=${VL}wikivoyage`); const e = j.entities && j.entities[q], sl = e && e.sitelinks && e.sitelinks[VL + 'wikivoyage']; title = sl && sl.title; } catch (e) {} }
  if (!title) return null;
  const j = await J(WV + 'action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=' + enc(title));
  const p = ((j.query && j.query.pages) || [])[0]; if (!p || !p.extract) return null;
  const secs = sectionsOf(p.extract), intro = paras(secs[0].body) || secs[0].body, bg = paras(sectionText(secs, /^(Hintergrund|Understand|Comprendre|Da sapere|Achtergrond|Förstå|Entender|Comprender|Entenda|Compreender|Conheça|Ymmärrä|Charakterystyka|Понять)/i));
  const text = pick(intro + ' ' + bg, 4, 620);
  return text.length > 80 ? { title: p.title, text } : null;
}
async function wdFacts(q, name) {
  const out = [];
  const qp = `SELECT ?p ?pLabel ?pDescription ?b ?sl WHERE { ?p wdt:P19 wd:${q}; wikibase:sitelinks ?sl. OPTIONAL{?p wdt:P569 ?b} SERVICE wikibase:label { bd:serviceParam wikibase:language "${WL},en". } } ORDER BY DESC(?sl) LIMIT 3`;
  const qf = `SELECT ?first WHERE { wd:${q} wdt:P1249 ?first } LIMIT 1`;
  const [pp, ff] = await Promise.all([J(SPARQL + enc(qp), 15000).catch(() => null), J(SPARQL + enc(qf), 15000).catch(() => null)]);
  const fb = ff && ff.results && ff.results.bindings[0];
  if (fb && fb.first) { const y = year(fb.first.value); if (y) out.push({ title: 'Erste Erwähnung', text: LG === 'de' ? `${name} wurde ${y} zum ersten Mal urkundlich erwähnt.` : I18N.fmt('{0} wurde {1} zum ersten Mal urkundlich erwähnt.', name, y) }); }
  ((pp && pp.results && pp.results.bindings) || []).forEach(b => {
    const n = b.pLabel && b.pLabel.value; if (!n || /^Q\d+$/.test(n) || out.length >= 3) return;
    const y = b.b ? year(b.b.value) : '', ds = b.pDescription ? b.pDescription.value : '';
    out.push({ title: n, url: b.p.value, text: LG === 'de' ? `In ${name} wurde ${y ? y + ' ' : ''}${n} geboren${ds ? ', ' + ds.replace(/\s*\(.*\)$/, '') : ''}.` : I18N.fmt(y ? 'In {0} wurde {1} {2} geboren{3}.' : 'In {0} wurde {2} geboren{3}.', name, y, n, ds ? ', ' + ds.replace(/\s*\(.*\)$/, '') : '') });
  });
  return out;
}
async function sage(name) {
  const w = shortName(name), key = (/-/.test(w) && w.split('-')[0].length >= 4) ? w.split('-')[0] : w;
  if (key.length < 3) return null;
  const j = await J(WS + `action=query&list=search&srsearch=${enc('"' + key + '"')}&srnamespace=0&srlimit=40&srprop=snippet`);
  const hits = ((j.query && j.query.search) || []).filter(h => /sage|legende/i.test(h.title) && !/(Inhalt|Register|Verzeichnis|Index|Vorrede|Einleitung)$/i.test(h.title) && (/\//.test(h.title) || h.title.includes(key)));
  hits.sort((a, b) => (b.title.split('/').pop().includes(key) ? 1 : 0) - (a.title.split('/').pop().includes(key) ? 1 : 0));
  for (const h of hits.slice(0, 3)) {
    try {
      const r = await J(WS + 'action=parse&prop=text&disableeditsection=1&disablelimitreport=1&page=' + enc(h.title));
      const html = r.parse && r.parse.text; if (!html) continue;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('table,style,script,sup,.noprint,.ws-noexport,.reference,.references,.mw-references-wrap,[class*="pagenum"],[class*="PageNumber"],.ws-header,#headerContainer,.prp-page-qualityheader').forEach(e => e.remove());
      let txt = [...doc.querySelectorAll('p')].map(p => p.textContent.replace(/\s+/g, ' ').trim()).filter(s => s.length > 40).join(' ');
      if (txt.length < 200) txt = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt.includes(key) && !h.title.includes(key)) continue;
      const text = pick(txt, 6, 820);
      if (text.length > 160) return { title: shortName(h.title.split('/').pop()), text, url: 'https://de.wikisource.org/wiki/' + enc(h.title.replace(/ /g, '_')) };
    } catch (e) {}
  }
  return null;
}

// ---------- alles zusammen ----------
const MEM = new Map(), LS = 'ortsg.cache.v1' + (WL === 'de' ? '' : '.' + WL), TTL = 14 * 864e5;
function lsGet() { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } }
function lsPut(k, v) { try { const c = lsGet(); c[k] = v; const ks = Object.keys(c).sort((a, b) => c[b].t - c[a].t); ks.slice(20).forEach(x => delete c[x]); localStorage.setItem(LS, JSON.stringify(c)); } catch (e) {} }
const wpUrl = t => `https://${WL}.wikipedia.org/wiki/` + enc(t.replace(/ /g, '_'));

async function load(lat, lon, opt) {
  opt = opt || {};
  const near = opt.radius || 3000, key = lat.toFixed(2) + ',' + lon.toFixed(2) + ':' + near;
  if (MEM.has(key)) return MEM.get(key);
  const c = lsGet()[key]; if (c && Date.now() - c.t < TTL) { MEM.set(key, c.v); return c.v; }
  const pages = await nearbyPages(lat, lon);
  const town = chooseTown(pages), tName = town ? shortName(town.title) : '';
  const sights = pages.filter(p => p !== town && p.d <= near && !/^(city|adm|country|state|river|waterbody|railwaystation|airport|edu|event)/.test(p.type) && !BAD.test(p.title + ' ' + p.desc) && KW.test(p.title + ' ' + p.desc))
    .sort((a, b) => a.d - b.d).slice(0, opt.maxSights || 3);
  const legend = pages.find(p => /легенд|предани|\b(Sage|Legende|legend|légende|leggenda|legende|sagn|sägen|sägner|leyenda|lenda|legenda|legendy|taru|predaja|pověst|povest|podanie)\b/i.test(p.title + ' ' + p.desc) && p.d < 8000 && !sights.includes(p));
  const [rTown, rIntro, rVoy, rFacts, rSage] = await Promise.all([
    town ? wpExtracts([town.title], false).catch(() => ({})) : {},
    wpExtracts(sights.concat(legend ? [legend] : []).map(p => p.title), true).catch(() => ({})),
    town ? voyage(town.q).catch(() => null) : null,
    town && town.q && opt.facts !== false ? wdFacts(town.q, tName).catch(() => []) : [],
    town && opt.sagen !== false && WL === 'de' ? sage(town.title).catch(() => null) : null]);
  const items = [];
  const add = it => { if (it.text && it.text.length > 40) items.push(it); };
  if (rVoy) add({ id: 'wv:' + rVoy.title, kind: 'Reiseführer', ic: 'luggage', title: tName, text: rVoy.text, src: SRC.wv, url: `https://${VL}.wikivoyage.org/wiki/` + enc(rVoy.title.replace(/ /g, '_')), ll: town.ll, d: town.d });
  if (town && rTown[town.title]) {
    const secs = sectionsOf(rTown[town.title]), hist = paras(sectionText(secs, /^(Geschichte|History|Histoire|Storia|Geschiedenis|Historie|Historik|Historia|História|Povijest|Dějiny|История)/i));
    const text = pick(hist || paras(secs[0].body), 5, 700);
    add({ id: 'wp:' + town.title + '#G', kind: 'Geschichte', ic: 'history_edu', title: tName, text, src: SRC.wp, url: wpUrl(town.title) + (hist ? (HIST[WL] || '') : ''), ll: town.ll, d: town.d });
  }
  sights.forEach(p => { const t = rIntro[p.title]; if (t) add({ id: 'wp:' + p.title, kind: 'Sehenswert', ic: iconOf(p.title + ' ' + p.desc), title: shortName(p.title), text: pick(t, 4, 560), src: SRC.wp, url: wpUrl(p.title), ll: p.ll, d: p.d }); });
  if (rSage) add({ id: 'ws:' + rSage.title, kind: 'Sage', ic: 'auto_stories', title: rSage.title, text: rSage.text, src: SRC.ws, url: rSage.url, ll: town.ll, d: town.d });
  else if (legend && rIntro[legend.title]) add({ id: 'wp:' + legend.title, kind: 'Sage', ic: 'auto_stories', title: shortName(legend.title), text: pick(rIntro[legend.title], 5, 700), src: SRC.wp, url: wpUrl(legend.title), ll: legend.ll, d: legend.d });
  (rFacts || []).slice(0, 2).forEach(f => add({ id: 'wd:' + f.title, kind: 'Wussten Sie schon?', ic: 'lightbulb', title: f.title, text: f.text, src: SRC.wd, url: f.url || ('https://www.wikidata.org/wiki/' + town.q), ll: town.ll, d: town.d }));
  const v = { place: tName || (sights[0] && shortName(sights[0].title)) || '', items };
  MEM.set(key, v); if (items.length) lsPut(key, { t: Date.now(), v });
  return v;
}

// Text zum Vorlesen: Art der Geschichte, Titel (wenn der Text nicht ohnehin damit beginnt), dann der Text
function speech(it) {
  if (it.kind === 'Wussten Sie schon?') return T('Wussten Sie schon?') + ' ' + it.text;
  const pre = it.kind === 'Sage' ? T('Eine Sage:') + ' ' : it.kind === 'Geschichte' ? T('Aus der Geschichte von') + ' ' : '';
  const starts = it.text.slice(0, 40).toLowerCase().includes(String(it.title).slice(0, 12).toLowerCase());
  return (pre ? pre + it.title + '. ' : starts ? '' : it.title + '. ') + it.text;
}
// in Abschnitte von 1–3 Sätzen teilen (kurze Pausen, Weiterlesen nach einer Navi-Ansage)
function chunks(t) {
  const s = sentences(t), out = []; let cur = '';
  s.forEach(x => { if (cur && cur.length + x.length > 230) { out.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x; });
  if (cur) out.push(cur); return out;
}

// ---------- Vorleser ----------
// opt: vol() 0..1, gate() → darf jetzt gesprochen werden?, onSpeak(text), onChange(state), onEnd(), onError()
// play(items, start, {single}) – single: nur diese eine Geschichte
function player(opt) {
  opt = opt || {};
  const NB = () => window.AndroidBridge && typeof AndroidBridge.speak === 'function' ? AndroidBridge : null;
  const P = { items: [], i: 0, s: 0, parts: null, single: false, st: 'idle', speaking: false, saw: false, t0: 0, hold: 0, utt: null, webDone: false, tm: 0 };
  let voice = null;
  const pickVoice = () => { try { const v = speechSynthesis.getVoices(); voice = v.find(x => /^de(-|_)DE/i.test(x.lang) && /google/i.test(x.name)) || v.find(x => /^de/i.test(x.lang)) || null; } catch (e) {} };
  if ('speechSynthesis' in window) { pickVoice(); try { speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (e) {} }
  const vol = () => { try { return Math.max(0.1, Math.min(1, opt.vol ? opt.vol() : 1)); } catch (e) { return 1; } };
  function say(t) {
    const nb = NB();
    if (nb) { try { const r = nb.speakV ? nb.speakV(t, LG, 1.0, vol()) : nb.speak(t, LG, 1.0); return r !== false; } catch (e) { return false; } }
    if (!('speechSynthesis' in window)) return false;
    const u = new SpeechSynthesisUtterance(t); u.lang = 'de-DE'; if (voice) u.voice = voice; u.volume = vol(); u.rate = 1.0;
    u.onend = u.onerror = () => { if (P.utt === u) P.webDone = true; };
    P.utt = u; P.webDone = false; speechSynthesis.speak(u); return true;
  }
  function hush() { const nb = NB(); P.utt = null; try { if (nb) nb.stop(); else if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {} }
  function othersBusy() { const nb = NB(); try { return nb ? !!nb.isSpeaking() : ('speechSynthesis' in window) && (speechSynthesis.speaking || speechSynthesis.pending); } catch (e) { return false; } }
  const state = () => {
    const it = P.items[P.i] || null, n = P.parts ? P.parts.length : 1;
    return { st: P.st, i: P.i, n: P.items.length, item: it, frac: it ? Math.min(1, (P.s + (P.speaking ? 0.5 : 0)) / n) : 0 };
  };
  const changed = () => { try { opt.onChange && opt.onChange(state()); } catch (e) {} };
  function tick() {
    if (P.st !== 'play') return;
    const now = Date.now();
    if (P.speaking) {
      const nb = NB(); let busy;
      try { busy = nb ? !!nb.isSpeaking() : !P.webDone; } catch (e) { busy = false; }
      if (busy) { P.saw = true; return; }
      if (nb && !P.saw && now - P.t0 < 2500) return;          // Sprachausgabe startet noch
      P.speaking = false; P.s++;
      if (P.s >= P.parts.length) {
        P.i++; P.s = 0; P.parts = null; P.hold = now + 900;
        if (P.i >= P.items.length || P.single) { finish(); return; }
      }
      changed(); return;
    }
    if (now < P.hold) return;
    if (opt.gate && !opt.gate()) return;
    if (othersBusy()) { P.hold = now + 700; return; }
    if (!P.parts) P.parts = chunks(speech(P.items[P.i]));
    try { opt.onSpeak && opt.onSpeak(P.parts[P.s]); } catch (e) {}
    if (!say(P.parts[P.s])) { P.st = 'idle'; changed(); try { opt.onError && opt.onError(); } catch (e) {} return; }
    P.speaking = true; P.saw = false; P.t0 = now; changed();
  }
  function finish() { P.st = 'idle'; P.speaking = false; clearInterval(P.tm); P.tm = 0; changed(); try { opt.onEnd && opt.onEnd(); } catch (e) {} }
  function run() { P.st = 'play'; if (!P.tm) P.tm = setInterval(tick, 300); changed(); tick(); }
  return {
    play(items, i, o) { if (P.speaking) hush(); P.single = !!(o && o.single); P.items = (items || []).slice(); P.i = Math.max(0, Math.min(i || 0, P.items.length - 1)); P.s = 0; P.parts = null; P.speaking = false; P.hold = 0; if (P.items.length) run(); else finish(); },
    pause() { if (P.st !== 'play') return; if (P.speaking) { hush(); P.speaking = false; } P.st = 'pause'; changed(); },
    resume() { if (P.st === 'pause') run(); },
    toggle() { if (P.st === 'play') this.pause(); else this.resume(); },
    next() { if (!P.items.length) return; if (P.speaking) { hush(); P.speaking = false; } P.i++; P.s = 0; P.parts = null; if (P.i >= P.items.length) finish(); else { P.hold = 0; run(); } },
    stop() { if (P.speaking) hush(); P.speaking = false; P.items = []; finish(); },
    // vor einer eigenen Ansage der App aufrufen: der laufende Abschnitt wird danach wiederholt
    yieldTo(text) {
      if (P.st !== 'play') return;
      if (P.speaking) { P.speaking = false; if (!NB()) hush(); }
      P.hold = Math.max(P.hold, Date.now() + 1800 + String(text || '').length * 80);
    },
    state, get busy() { return P.st === 'play' || P.st === 'pause'; }
  };
}

window.Ortsgeschichten = { load, player, speech, sources: SRC, _t: { sentences, pick, clean, chooseTown, sectionsOf, sectionText } };
})();
