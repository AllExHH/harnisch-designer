# Harnisch-Designer

Ein freies Werkzeug zum Entwerfen von Lederharnischen. Du gibst deine Körpermaße ein, wie sie ein Schneider nimmt, wählst eine Vorlage und verschiebst die Ringe am 3D-Körper. Das Tool legt jeden Riemen straff über den Körper und berechnet daraus die Zuschnittlängen mit allen Zugaben.

## Funktionen

- **Realistischer Körper aus Maßen:** Grundlage ist das freie [MakeHuman](https://github.com/makehumancommunity/makehuman)-Modell (Modelldaten CC0). Wie bei BodySlide gibt es Formziele (Slider); das Tool stellt sie selbst so ein, dass das Modell deine Maße trifft: Körpergröße, Hals, Schulterbreite, Brust, Unterbrust, Taille, Hüfte, Oberschenkel, Rückenlänge, vordere Länge, Brustpunktabstand, Brustpunkthöhe, Hüfttiefe. Die Messkontrolle zeigt jede Abweichung an (meist unter 1,5 cm).
- **Schneiderpuppe:** vereinfachtes Modell, das die Umfänge exakt trifft und ohne Daten-Download sofort läuft.
- **Vorlagen (30):** 4 Grundformen und 26 Vorlagen, deren Riemenführung gängigen Damen-Harnischen aus Shop- und eBay-Suchen nachempfunden ist (eigene Namen), geordnet nach Brust und Oberkörper, Body und Ganzkörper, Ketten sowie Gurte und Hüfte. Darunter Ring-BH mit runden Cuprahmen, Dreiring-Neckholder mit 90-mm-Ringen, Strapsgürtel-Stern, Leiter-Body, Ketten-Body, Ketten-Netz mit Fransen, breiter Taillengurt mit D-Ringen.
- **Ketten:** Riemen und Gurte können Ketten sein (Anker fein/mittel/massiv, Panzerkette). Sie hängen in Bögen (Kettenlinie genähert), zählen nicht zum Lederbedarf und erscheinen mit Länge, Gewicht und Karabinern in der Beschlagliste.
- **Materialien:** Blankleder, Sattlerleder, Nappa, Lackleder, Wetlook, Biothane und Elastikband mit eigener Stärke, Oberfläche und Dehnung (weiche und elastische Riemen werden entsprechend kürzer zugeschnitten); 8 Lederfarben; Beschläge in Chrom, Edelstahl, Schwarz, Gunmetal, Messing, Gold und Roségold.
- **Beschläge im Detail:** O-Ringe, D-Ringe und Herzringe in eigener Größe, Mittelsteg-Schnallen mit Dorn, Lederschlaufe und Lochreihe auf der Zunge, Umschläge um den Draht mit Hohlnieten, Nietkreuzungen, Strapshalter, Pyramiden-Ziernieten und einzeln modellierte Kettenglieder. Alles wird aus den eingestellten Maßen erzeugt (kein festes 3D-Modell), damit Ringdurchmesser, Drahtstärke und Riemenbreite stimmen.
- **Unterschiedliche Breiten:** Halsbänder und Taillengurte können breiter sein als die Riemen; Lederbedarf je Breite, bei Gurten ab 30 mm zusätzlich der Umfang an Ober- und Unterkante für den Konturschnitt.
- **Bearbeiten:** Ring oder Riemen anklicken: Art (O-, D-, Herzring, Schnalle, Nietkreuzung, Strapshalter, freies Ende), Innendurchmesser und Draht ändern, Riemen umbenennen, Breite, Kette und Durchhang einstellen, löschen. „Ring einfügen“ teilt einen Riemen oder setzt einen freien Ring auf den Körper, „Riemen ziehen“ verbindet zwei Ringe. Bei aktivem „Symmetrisch“ gilt jede Änderung auch für die Gegenseite. Geänderte Vorlagen sind mit ✎ markiert und lassen sich zurücksetzen.
- **Ringe verschieben:** Ringe mit der Maus am Körper ziehen, optional symmetrisch. Mit Umschalt-Taste wird ein ganzer Gurt in der Höhe verschoben.
- **Echte Laufwege:** Verbindungsriemen liegen als straffe Pfade auf dem Körper (sie überspannen Mulden wie echtes Leder). Gurte werden wie mit dem Maßband auf ihrer Höhe gemessen.
- **Zuschnitt:** Laufweg minus Ringradius, plus Umschlag zum Vernieten, an Schnallen plus Lochreihe und Zungenspitze, plus Bewegungszugabe. Dazu Beschlagliste (Ringe, Schnallen, Schlaufen, Nieten) und Lederbedarf mit Verschnitt. Export als CSV in die Zwischenablage.

## Starten

```
python3 -m http.server -d dist 8000
```

Dann http://localhost:8000 öffnen. Das realistische Körpermodell (`dist/data/body.json`) wird per fetch geladen und braucht deshalb einen Webserver; direkt als Datei geöffnet läuft das Tool mit der Schneiderpuppe. three.js kommt von cdnjs.

## Entwickeln

```
src/core.js                  Schneiderpuppe, Riemenpfade, Zuschnittrechnung (ohne Browser lauffähig)
src/body-mesh.js             realistischer Körper: Formziele lösen, Maße am Mesh messen, Höhenkarte für Riemen
src/ui.html                  Oberfläche und 3D-Ansicht (three.js r128)
tools/build-body-data.mjs    lädt MakeHuman-Grundmesh und Formziele, bestimmt Messpunkte, schreibt data/body.json
build.py                     setzt alles zu dist/ zusammen
test/run.js                  prüft beide Körpermodelle und alle Vorlagen
```

```
node tools/build-body-data.mjs   # nur nötig, wenn sich die Körperdaten ändern sollen
python3 build.py                 # baut dist/
node test/run.js                 # Tests
```

## So wird gerechnet

1. **Realistischer Körper:** Das MakeHuman-Grundmesh wird mit Geschlechts- und Maß-Formzielen verformt (wie die Slider in BodySlide). Ein Gauß-Newton-Löser stellt die Formziel-Gewichte so ein, dass die am Mesh gemessenen Maße deinen Eingaben entsprechen. Gemessen wird wie mit dem Maßband: Umfänge als konvexe Hülle eines Schnitts auf der richtigen Höhe, Längen entlang des Mittelprofils. Danach wird der Körper in eine zylindrische Höhenkarte r(θ, y) umgerechnet, auf der die Riemen liegen.
1. **Schneiderpuppe:** Der Torso ist eine Folge von Querschnitten (Ellipsen mit getrennter Vorder- und Rückentiefe), dazwischen monoton interpoliert. Jeder Querschnitt wird so skaliert, dass seine konvexe Hülle (das, was ein Maßband misst) dem eingegebenen Umfang entspricht. Die Brust ist eine zusätzliche Wölbung, deren Höhe so gelöst wird, dass der Brustumfang stimmt.
2. Knoten (Ringe, Schnallen) hängen an Körperhöhen wie Brustpunkt, Unterbrust oder Taille und wandern mit, wenn sich Maße ändern.
3. Ein Riemen zwischen zwei Knoten wird als Polylinie so lange verkürzt und aus dem Körper heraus projiziert, bis er straff anliegt.

## Verwandte Projekte

Die Idee von Grundkörper plus Slidern stammt von [BodySlide and Outfit Studio](https://github.com/ousnius/BodySlide-and-Outfit-Studio) (GPL-3.0). Weil dieses Projekt ebenfalls unter GPL-3.0 steht, kann Code von dort übernommen werden, mit Quellenangabe.

## Lizenz

Code: GPL-3.0. Die Körperdaten in `data/body.json` stammen aus MakeHuman und stehen unter CC0 1.0 (siehe https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md).

GPL-3.0, siehe [LICENSE](LICENSE). Alle Längen sind rechnerische Richtwerte: vor dem Zuschneiden mit einem Probestreifen testen.
