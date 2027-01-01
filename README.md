# Reise Navi

Navigation für **Wohnmobil, PKW, Fahrrad und zu Fuß** auf OpenStreetMap-Basis – kostenlos, ohne Werbung, ohne Anmeldung, ohne Tracking.
Im Wohnmobil-Modus berücksichtigt die Route Höhe, Breite, Länge und Gewicht des eigenen Fahrzeugs.

## Herunterladen
- **Android:** neueste APK unter [Releases](https://github.com/Burkhard144/reise-navi/releases/latest) herunterladen und installieren
  (beim ersten Mal „Unbekannte Apps installieren“ erlauben). Neue Versionen werden einfach darüber installiert.
- **iPhone und Browser:** [burkhard144.github.io/reise-navi](https://burkhard144.github.io/reise-navi/) in Safari öffnen → „Teilen“ → „Zum Home-Bildschirm“.
  Die Web-Version wird bei jeder Änderung automatisch über GitHub Pages neu veröffentlicht.

## Funktionen
Routen mit Fahrzeugmaßen, Sprachansagen, Tempolimits, Blitzer (Deutschland per Schalter), Verkehrsmeldungen der deutschen Autobahnen,
Stellplätze und Tankstellen entlang der Route, Wetter, Höhenprofil, Spritkosten, Tagesetappen, eigene Notizen und Sterne zu Plätzen,
Zuhause (auch als Kurzbefehl auf dem Startbildschirm), Sprachbefehle (Android), Ortsgeschichten unterwegs („Erzähl mir was“: Burgen, Orte und Sagen aus Wikipedia, Wikivoyage, Wikisource und Wikidata, `www/geschichten.js`), Panorama-Regler (Schnell ans Ziel ↔ Maximales Urlaubsgefühl, umfährt längere Autobahn-Baustellen), Panne – Hilfe holen (Pannen-Zettel mit Autobahn, Fahrtrichtung, Kilometer und Fahrzeugmaßen, Abschleppdienste und Werkstätten, `www/panne.js`), Netz unterwegs messen mit Netz-Karte (`www/netz.js`), Hinweise unterwegs (einzeln abschaltbar): scharfe Kurven, Kehren, Gefälle, Schotter und Kopfsteinpflaster, Bahnübergänge, Wildwechsel, Gegenlicht, Tempolimits nach Uhrzeit, Wintersperren, zu schmale Autobahn-Baustellen, Rastanlagen-Leiste, letzter Supermarkt vor dem Stellplatz, Akku-Warnung (Android); „Was erreiche ich?“ (Stell- und Campingplätze in 1–3 Stunden), beste Abfahrtszeit nach dem Wetter, Maut-Schätzung, Wetter für die Nacht am Ziel, Öffnungszeiten am Ziel, Fahrradträger/Anhänger, Pause mit Rastplatz-Vorschlag, sehr lange Strecken (über 1500 km) werden automatisch in Teilen berechnet, Ziele ohne Zufahrt werden an die nächste befahrbare Straße gelegt, Höhen- und Gewichtsgrenzen nur auf den wirklich befahrenen Straßen, Maut und Vignetten je Land mit Buchungsstellen und Mautbox-Abdeckung (ADAC Camper-Mautbox), Zwischenstopps aus der Suche („+ Stopp“) oder durch langes Drücken auf die Karte, Kontakte-Import (vCard) und Google-Maps-Links in der Suche; Aufklapp-Menü, verschiebbare Knöpfe, eigene Kategorien, Zwischenstopp und „Wo sind wir?“ per Sprache, Mitfahren ohne Navigation, Ankunft bleibt bis zum Parken aktiv, größere Kartenschrift, Ansagen lauter bei hohem Tempo, Internetradio, GPX-Touren, mehrere Fahrzeuge, Favoriten, Sicherung.
**Sprachen** (`www/i18n.js`, Pakete in `www/lang/`): Sprachwahl beim ersten Start (änderbar unter Einstellungen → Karte & Darstellung) – Deutsch, Englisch, Niederländisch, Französisch, Dänisch, Italienisch, Schwedisch, Norwegisch, Spanisch, Portugiesisch, Finnisch, Kroatisch, Polnisch, Tschechisch und Russisch: Oberfläche, Ansagen, Zahlen und Datum, Ortsnamen auf der Karte, Abbiegehinweise, Ortssuche, Wikipedia und Ortsgeschichten in dieser Sprache. Sprachbefehle bisher nur auf Deutsch. Die Sprachpakete entstehen aus den Übersetzungen der Camper App (dort `tools/sprachpakete_reise_navi.py`).
Karten: OpenFreeMap, OpenTopoMap, Satellit (Sentinel-2) – Spritpreise in Frankreich (prix-carburants, Licence Ouverte 2.0) und Österreich (E-Control Spritpreisrechner) ohne Key – mit eigenem kostenlosen Key zusätzlich Spritpreise in Deutschland (Tankerkönig) und MapTiler-Karten.

## Datenschutz
Kein eigener Server, keine Cookies, keine Werbung. Alle Daten bleiben auf dem Gerät. Für Sprachbefehle nutzt die Android-App die Spracherkennung des Handys (meist Google).
Kartenprogramm (MapLibre GL JS) und Schrift (Overpass) werden beim Bauen in die App gepackt (`tools/vendor.mjs`).
Welche Dienste welche Anfragen bekommen, steht in der App unter Einstellungen → „Datenschutz & Rechtliches“.

## Selbst bauen
- **Android:** GitHub Actions baut bei jeder Änderung an `main` automatisch (`.github/workflows/apk.yml`).
  Der Signierschlüssel liegt **nicht** im Repository, sondern in den GitHub-Secrets `KEYSTORE_BASE64` und `KEYSTORE_PASSWORD`.
  Wer das Projekt kopiert (Fork), braucht einen eigenen Schlüssel und sollte eine eigene App-Kennung (`applicationId`) verwenden.
- **Web-Version:** `npm install` und dann `node tools/build-web.mjs` → Ordner `web-dist` (bei GitHub veröffentlicht das der Ablauf „Web-Version veröffentlichen“ automatisch auf GitHub Pages).

## Veränderte Versionen (Forks)
Offiziell sind nur die [Releases](https://github.com/Burkhard144/reise-navi/releases) in diesem Repository und die Web-Version unter
[burkhard144.github.io/reise-navi](https://burkhard144.github.io/reise-navi/). Veränderte Versionen anderer stammen **nicht** vom Herausgeber von Reise Navi;
für deren Inhalt ist verantwortlich, wer sie verbreitet. Wer eine eigene Version weitergibt:
- kennzeichnet sie als verändert (GPL-3.0, Abschnitt 5) und gibt ihr bitte einen eigenen Namen (`NAVI_APPNAME`) und eine eigene App-Kennung,
- trägt in `config.js` die **eigenen** Herausgeberangaben ein (`NAVI_OWNER`, `NAVI_CONTACT`, `NAVI_AUTHORITY`, `NAVI_HOSTING`) oder legt sie als
  GitHub-Secret `NAVI_HERAUSGEBER` an (`Name, Anschrift | E-Mail | Aufsichtsbehörde`, siehe `tools/herausgeber.mjs`),
- nutzt für `NAVI_SERVERCONF` eine eigene Datei und ersetzt die Kontaktadresse in der Kennung (User-Agent in `MainActivity.kt`).

## Hinweis für Forks: Dienste Dritter
Die App nutzt freie Dienste, die jeweils eigene Bedingungen haben – wer eine eigene Version verbreitet, muss diese selbst einhalten, u. a.:
[FOSSGIS-Server](https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen) (Routing, Overpass; max. 1 Anfrage/s),
[Photon](https://photon.komoot.io), [Open-Meteo](https://open-meteo.com), die Spritpreise aus Frankreich
([prix-carburants](https://data.economie.gouv.fr/explore/dataset/prix-des-carburants-en-france-flux-instantane-v2/), Licence Ouverte 2.0 – Quelle und Stand angeben)
und Österreich ([E-Control](https://www.spritpreisrechner.at)) und das Satellitenbild
[EOxCloudless](https://cloudless.eox.at) (nur **nicht-kommerziell**, CC BY-NC-SA 4.0).
Bewusst **nicht** enthalten, weil deren Bedingungen eine öffentlich verteilte App nicht abdecken: OSM-Standardkacheln,
Nominatim und das Regenradar von RainViewer (im Code mit `RADAR_ON = false` abgeschaltet).
Die App setzt eine eigene Kennung (User-Agent „ReiseNavi“) – bitte in einem Fork durch eine eigene ersetzen.
Die Serveradressen (Routing, Suche, Overpass) stehen zentral in [`server.json`](server.json). Die App liest diese Datei beim Start
(höchstens alle 6 Stunden, nach einem Serverausfall sofort). Wird ein Server stillgelegt, genügt es, dort die neue Adresse einzutragen –
ohne neue App-Version. Ein Fork trägt in `config.js` bei `NAVI_SERVERCONF` die Adresse seiner eigenen Datei ein.

## Lizenz
Reise Navi ist freie Software: Sie darf unter den Bedingungen der **GNU General Public License Version 3** (GPL-3.0) genutzt,
verändert und weitergegeben werden. Wer eine veränderte Version weitergibt, muss deren Quellcode ebenfalls unter der GPL-3.0 offenlegen.
Den vollständigen Lizenztext enthält die Datei [LICENSE](LICENSE). Die Software wird ohne jede Gewähr bereitgestellt.

Enthaltene Bibliotheken behalten ihre eigenen Lizenzen: MapLibre GL JS (BSD-3-Clause), Schrift Overpass (SIL Open Font License 1.1).
Kartendaten © OpenStreetMap-Mitwirkende (ODbL).

Herausgeber der offiziellen App: siehe in der App unter Einstellungen → „Datenschutz & Rechtliches“.
