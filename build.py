#!/usr/bin/env python3
"""Baut dist/index.html aus src/ui.html und src/core.js.
Aufruf: python3 build.py [three.js-URL oder Pfad]"""
import sys, pathlib
root = pathlib.Path(__file__).parent
three = sys.argv[1] if len(sys.argv) > 1 else 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'
ui = (root / 'src/ui.html').read_text(encoding='utf-8')
core = (root / 'src/core.js').read_text(encoding='utf-8')
(root / 'dist').mkdir(exist_ok=True)
(root / 'dist/index.html').write_text(ui.replace('/*CORE*/', core).replace('/*THREE*/', three), encoding='utf-8')
print('dist/index.html geschrieben')
