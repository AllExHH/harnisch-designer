#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Lädt das MakeHuman-Grundmesh und ausgewählte Formziele (Assets: CC0 1.0)
// und schreibt sie kompakt nach data/body.json.
// Aufruf: node tools/build-body-data.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data';
const DM = 10; // MakeHuman rechnet in Dezimetern, wir in cm

// Formziele: Name -> Datei (signierte Paare werden als "-decr|incr" zusammengefasst)
const PAIRS = {
  neck: 'measure/measure-neck-circ', shoulder: 'measure/measure-shoulder-dist', bust: 'measure/measure-bust-circ',
  underbust: 'measure/measure-underbust-circ', waist: 'measure/measure-waist-circ', hip: 'measure/measure-hips-circ',
  thigh: 'measure/measure-thigh-circ', backLen: 'measure/measure-napetowaist-dist', hipDepth: 'measure/measure-waisttohip-dist',
  chestWidth: 'measure/measure-frontchest-dist', bpDist: 'breast/breast-dist', bpHeight: ['breast/breast-trans-down', 'breast/breast-trans-up'],
};
const SINGLE = {
  female: 'macrodetails/caucasian-female-young', male: 'macrodetails/caucasian-male-young',
  cupMax: 'breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness',
  cupMin: 'breast/female-young-averagemuscle-averageweight-mincup-averagefirmness',
};

const get = async (p) => { const r = await fetch(`${SRC}/${p}`); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.text(); };
const parseTarget = (txt) => {
  const m = new Map();
  for (const l of txt.split('\n')) { if (!l || l[0] === '#') continue; const p = l.trim().split(/\s+/); if (p.length >= 4) m.set(+p[0], [+p[1] * DM, +p[2] * DM, +p[3] * DM]); }
  return m;
};

const obj = await get('3dobjs/base.obj');
const V = [], faces = [], groups = {};
let g = '';
for (const l of obj.split('\n')) {
  if (l.startsWith('v ')) V.push(l.split(/\s+/).slice(1, 4).map((x) => +x * DM));
  else if (l.startsWith('g ')) g = l.slice(2).trim();
  else if (l.startsWith('f ')) {
    const f = l.split(/\s+/).slice(1).filter(Boolean).map((x) => +x.split('/')[0] - 1);
    if (g === 'body') faces.push(f);
    else if (g.startsWith('joint-')) (groups[g] = groups[g] || new Set()).add(...f), f.forEach((i) => groups[g].add(i));
  }
}
// Teilmenge: Körper + Gelenk-Helfer
const keep = new Set(faces.flat());
const JOINTS = ['joint-neck', 'joint-l-clavicle', 'joint-r-clavicle', 'joint-l-shoulder', 'joint-r-shoulder', 'joint-pelvis', 'joint-spine-1', 'joint-spine-2', 'joint-spine-3', 'joint-l-upper-leg', 'joint-r-upper-leg', 'joint-l-knee', 'joint-r-knee'];
for (const j of JOINTS) for (const i of groups[j]) keep.add(i);
const old = [...keep].sort((a, b) => a - b);
const map = new Map(old.map((o, i) => [o, i]));
const pos = old.map((o) => V[o]);
const tri = [];
for (const f of faces) { const q = f.map((i) => map.get(i)); for (let k = 1; k < q.length - 1; k++) tri.push(q[0], q[k], q[k + 1]); }
const joints = Object.fromEntries(JOINTS.map((j) => [j.replace('joint-', ''), [...groups[j]].map((i) => map.get(i))]));

const b64 = (ta) => Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength).toString('base64');
const pack = (m) => { // nur Punkte der Teilmenge, Deltas in 1/100 mm als Int16? -> 1/100 cm reicht
  const e = [...m].filter(([i]) => map.has(i));
  const idx = new Uint16Array(e.map(([i]) => map.get(i)));
  const d = new Int16Array(e.length * 3);
  e.forEach(([, v], k) => { for (let c = 0; c < 3; c++) d[k * 3 + c] = Math.max(-32767, Math.min(32767, Math.round(v[c] * 100))); });
  return { i: b64(idx), d: b64(d) };
};
const targets = {};
for (const [k, p] of Object.entries(SINGLE)) targets[k] = pack(parseTarget(await get(`targets/${p}.target`)));
for (const [k, p] of Object.entries(PAIRS)) {
  const [dn, up] = Array.isArray(p) ? p : [`${p}-decr`, `${p}-incr`];
  targets[k] = { decr: pack(parseTarget(await get(`targets/${dn}.target`))), incr: pack(parseTarget(await get(`targets/${up}.target`))) };
  process.stdout.write('.');
}
// Fixe Messpunkte (Vertex-Indizes) am weiblichen Körper mit großer Brust bestimmen
const W = pos.map((p) => p.slice());
const unb = (s, T) => { const b = Buffer.from(s, 'base64'); const c = new Uint8Array(b); return new T(c.buffer); };
const addT = (t, w) => { const i = unb(t.i, Uint16Array); const d = unb(t.d, Int16Array); i.forEach((v, k) => { for (let c = 0; c < 3; c++) W[v][c] += w * d[k * 3 + c] / 100; }); };
addT(targets.female, 1); addT(targets.cupMax, 1);
const J = (n) => { const ids = joints[n]; const s = [0, 0, 0]; ids.forEach((i) => { for (let c = 0; c < 3; c++) s[c] += W[i][c] / ids.length; }); return s; };
const bodyIdx = [...new Set(tri)];
const sh = J('l-shoulder'), cl = J('l-clavicle'), nk = J('neck'), pel = J('pelvis'), kn = J('l-knee');
const pick = (filter, score) => { let best = -1, bs = -Infinity; for (const i of bodyIdx) { const p = W[i]; if (filter(p) && score(p) > bs) { bs = score(p); best = i; } } return best; };
const lm = {};
lm.nippleL = pick((p) => p[0] > 2 && p[0] < sh[0] - 4 && p[1] < sh[1] - 4 && p[1] > sh[1] - 35, (p) => p[2]);
const nip = W[lm.nippleL];
// Strahltest gegen das Mesh
const triW = (k) => [W[tri[k * 3]], W[tri[k * 3 + 1]], W[tri[k * 3 + 2]]];
const cast = (o, d) => {
  let best = Infinity;
  for (let k = 0; k < tri.length / 3; k++) {
    const [a, b, c] = triW(k);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-9) continue;
    const t0 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
    const u = (t0[0] * p[0] + t0[1] * p[1] + t0[2] * p[2]) / det; if (u < 0 || u > 1) continue;
    const q = [t0[1] * e1[2] - t0[2] * e1[1], t0[2] * e1[0] - t0[0] * e1[2], t0[0] * e1[1] - t0[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) continue;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; if (t > 1e-6 && t < best) best = t;
  }
  return best < Infinity ? [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best] : null;
};
const nearest = (p) => { let best = -1, bd = Infinity; for (const i of bodyIdx) { const q = W[i]; const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (d < bd) { bd = d; best = i; } } return best; };
// Knick im Vorderprofil (größte zweite Ableitung) zwischen y0 und y1
const corner = (x, y0, y1, step = 0.5) => {
  const pts = []; for (let y = y0; y <= y1; y += step) { const h = cast([x, y, 100], [0, 0, -1]); if (h) pts.push(h); }
  let best = null, bc = -Infinity;
  for (let k = 2; k < pts.length - 2; k++) { const c = pts[k - 2][2] + pts[k + 2][2] - 2 * pts[k][2]; if (c > bc) { bc = c; best = pts[k]; } }
  return best;
};
// Halsgrube: hinterster Punkt des vorderen Mittelprofils zwischen Brust und Kinn
const frontMin = (x, y0, y1) => { let best = null; for (let y = y0; y <= y1; y += 0.25) { const h = cast([x, y, 100], [0, 0, -1]); if (h && (!best || h[2] < best[2])) best = h; } return best; };
lm.foldL = nearest(corner(nip[0], nip[1] - 16, nip[1] - 2));
lm.jugular = nearest(cast([0.05, cl[1] + 1.5, 100], [0, 0, -1]));
lm.c7 = nearest(cast([0.05, nk[1] + 1, -100], [0, 0, 1]));
// Schulterpunkt: äußerer Rand des Schulterdachs über dem Schultergelenk
lm.acromionL = nearest(cast([sh[0] + 2, sh[1], sh[2]], [0, 1, 0]));
lm.crotch = pick((p) => Math.abs(p[0]) < 0.6 && p[1] < pel[1] && p[1] > kn[1], (p) => -p[1]);
// Spiegelpunkte (rechts = x negativ)
const mirror = (i) => { const p = pos[i]; let best = -1, bd = Infinity; for (const j of bodyIdx) { const q = pos[j]; const d = (q[0] + p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (d < bd) { bd = d; best = j; } } return best; };
lm.nippleR = mirror(lm.nippleL); lm.foldR = mirror(lm.foldL); lm.acromionR = mirror(lm.acromionL);
console.log('\nMesspunkte', Object.fromEntries(Object.entries(lm).map(([k, i]) => [k, W[i].map((v) => +v.toFixed(1))])));

const out = {
  source: 'MakeHuman base.obj + targets (makehumancommunity/makehuman, master), assets CC0 1.0', units: 'cm',
  nVerts: pos.length, pos: b64(new Float32Array(pos.flat())), tri: b64(new Uint16Array(tri)), joints, landmarks: lm, targets,
};
mkdirSync(join(ROOT, 'data'), { recursive: true });
const txt = JSON.stringify(out);
writeFileSync(join(ROOT, 'data/body.json'), txt);
console.log(`data/body.json: ${pos.length} Punkte, ${tri.length / 3} Dreiecke, ${(txt.length / 1024).toFixed(0)} KB`);
