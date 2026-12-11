#!/usr/bin/env python3
"""Baut dist/ aus src/ und data/.
Aufruf: python3 build.py [three.js-URL oder Pfad]"""
import sys, shutil, pathlib
root = pathlib.Path(__file__).parent
three = sys.argv[1] if len(sys.argv) > 1 else 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'
read = lambda p: (root / p).read_text(encoding='utf-8')
html = read('src/ui.html').replace('/*CORE*/', read('src/core.js')).replace('/*MESH*/', read('src/body-mesh.js')).replace('/*THREE*/', three)
(root / 'dist/data').mkdir(parents=True, exist_ok=True)
(root / 'dist/index.html').write_text(html, encoding='utf-8')
shutil.copy(root / 'data/body.json', root / 'dist/data/body.json')
print('dist/index.html und dist/data/body.json geschrieben')
