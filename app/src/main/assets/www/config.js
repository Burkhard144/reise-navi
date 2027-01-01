// Reise Navi – Ausgabe zum Weitergeben: keine eingebauten Zugangsschlüssel.
// Freiwillig können eigene Keys für Tankerkönig (Spritpreise) und MapTiler (zwei Karten) eingetragen werden.
window.NAVI_KEYS = {};
window.NAVI_EDITION = 'freunde';
window.NAVI_APPNAME = 'Reise Navi';
// Herausgeber und Kontakt für „Datenschutz & Rechtliches“ (Art. 13 DSGVO, § 18 MStV).
// Hier absichtlich leer: Die offizielle App bekommt die Angaben erst beim Bauen (tools/herausgeber.mjs, Secret NAVI_HERAUSGEBER).
// Wer das Projekt kopiert (Fork), trägt hier seine eigenen Angaben ein – Name mit Anschrift, E-Mail, Aufsichtsbehörde.
window.NAVI_OWNER = '';
window.NAVI_CONTACT = '';
window.NAVI_AUTHORITY = '';
window.NAVI_HOSTING = 'GitHub Pages der GitHub Inc., USA';
// Zentrale Datei mit den Serveradressen (Routing, Suche, Overpass). Änderungen dort übernehmen alle Apps ohne Update.
window.NAVI_SERVERCONF = 'https://raw.githubusercontent.com/Burkhard144/reise-navi/main/server.json';
