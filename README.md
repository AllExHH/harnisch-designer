# Harnisch-Designer

Ein freies Werkzeug zum Entwerfen von Lederharnischen. Du gibst deine Körpermaße ein, wie sie ein Schneider nimmt, wählst eine Vorlage und verschiebst die Ringe am 3D-Körper. Das Tool legt jeden Riemen straff über den Körper und berechnet daraus die Zuschnittlängen mit allen Zugaben.

## Funktionen

- **Körper aus Maßen:** Körpergröße, Hals, Schulterbreite, Brust, Unterbrust, Taille, Hüfte, Oberschenkel, Rückenlänge, vordere Länge, Brustpunktabstand und mehr. Die Umfänge werden am Modell exakt getroffen und angezeigt (Messkontrolle).
- **Vorlagen:** Bra-Harness, Ring-Cross, Bodyharness, Ganzkörper mit Beinschlaufen.
- **Ringe verschieben:** Ringe mit der Maus am Körper ziehen, optional symmetrisch. Mit Umschalt-Taste wird ein ganzer Gurt in der Höhe verschoben.
- **Echte Laufwege:** Verbindungsriemen liegen als straffe Pfade auf dem Körper (sie überspannen Mulden wie echtes Leder). Gurte werden wie mit dem Maßband auf ihrer Höhe gemessen.
- **Zuschnitt:** Laufweg minus Ringradius, plus Umschlag zum Vernieten, an Schnallen plus Lochreihe und Zungenspitze, plus Bewegungszugabe. Dazu Beschlagliste (Ringe, Schnallen, Schlaufen, Nieten) und Lederbedarf mit Verschnitt. Export als CSV in die Zwischenablage.

## Starten

`dist/index.html` im Browser öffnen. Es wird keine Installation gebraucht; three.js wird von cdnjs geladen.

## Entwickeln

```
src/core.js   Körpermodell, Riemenpfade, Zuschnittrechnung (ohne Browser lauffähig)
src/ui.html   Oberfläche und 3D-Ansicht (three.js r128)
build.py      setzt beides zu dist/index.html zusammen
```

```
python3 build.py            # baut dist/index.html
node -e "const C=require('./src/core.js'); const b=C.buildBody(C.PRESETS.frau); console.log(b.circAt(b.L.yB))"
```

## So wird gerechnet

1. Der Torso ist eine Folge von Querschnitten (Ellipsen mit getrennter Vorder- und Rückentiefe), dazwischen monoton interpoliert. Jeder Querschnitt wird so skaliert, dass seine konvexe Hülle (das, was ein Maßband misst) dem eingegebenen Umfang entspricht. Die Brust ist eine zusätzliche Wölbung, deren Höhe so gelöst wird, dass der Brustumfang stimmt.
2. Knoten (Ringe, Schnallen) hängen an Körperhöhen wie Brustpunkt, Unterbrust oder Taille und wandern mit, wenn sich Maße ändern.
3. Ein Riemen zwischen zwei Knoten wird als Polylinie so lange verkürzt und aus dem Körper heraus projiziert, bis er straff anliegt.

## Verwandte Projekte

Die Idee von Grundkörper plus Slidern stammt von [BodySlide and Outfit Studio](https://github.com/ousnius/BodySlide-and-Outfit-Studio) (GPL-3.0). Weil dieses Projekt ebenfalls unter GPL-3.0 steht, kann Code von dort übernommen werden, mit Quellenangabe.

## Lizenz

GPL-3.0, siehe [LICENSE](LICENSE). Alle Längen sind rechnerische Richtwerte: vor dem Zuschneiden mit einem Probestreifen testen.
