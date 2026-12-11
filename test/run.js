// Prüft Körpermodelle und Vorlagen: node test/run.js
const path = require('path'), fs = require('fs');
const C = require('../src/core.js'); Object.assign(global, { hull: C.hull, perim: C.perim, clamp: C.clamp, lerp: C.lerp });
const MB = require('../src/body-mesh.js');
const D = MB.load(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/body.json'))));
let fail = 0;
const ok = (c, msg) => { if (!c) { fail++; console.log('FEHLER:', msg); } };
for (const sex of ['frau', 'mann']) {
  for (const kind of ['puppe', 'mesh']) {
    const m = C.PRESETS[sex];
    const t0 = Date.now();
    const body = kind === 'mesh' ? MB.build(D, m, sex) : C.buildBody(m);
    console.log(`${sex}/${kind}: ${Date.now() - t0} ms`);
    for (const [n, got, want] of body.check) { ok(Math.abs(got - want) < 2.5, `${sex}/${kind} ${n}: ${got.toFixed(1)} statt ${want}`); }
    console.log('  Kontrolle:', body.check.map(([n, g, w]) => `${n} ${g.toFixed(1)}/${w}`).join(', '));
    console.log('  Höhen:', Object.entries(body.L).map(([k, v]) => k + '=' + v.toFixed(1)).join(' '));
    for (const [tk, tpl] of Object.entries(C.TEMPLATES)) {
      const t1 = Date.now();
      const r = C.solve(body, tpl, {});
      const bad = r.pieces.filter((p) => !(p.path > 2 && p.path < 120));
      ok(!bad.length, `${sex}/${kind}/${tk}: unplausible Längen ${bad.map((p) => p.name + ' ' + p.path.toFixed(1)).join(', ')}`);
      console.log(`  ${tk.padEnd(5)} ${String(Date.now() - t1).padStart(4)} ms  gesamt ${(r.total / 100).toFixed(2)} m  ` + C.groupPieces(r.pieces).map((p) => `${p.name} ${p.path.toFixed(1)}${p.qty > 1 ? '×' + p.qty : ''}`).join(', '));
    }
  }
}
console.log(fail ? `${fail} Fehler` : 'alles ok');
process.exit(fail ? 1 : 0);
