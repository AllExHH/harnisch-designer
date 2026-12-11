// SPDX-License-Identifier: GPL-3.0-or-later
// Harnisch-Designer – https://github.com/AllExHH/harnisch-designer
// ===== Harnisch-Kern: Körper aus Maßen, Riemenpfade, Zuschnitt =====
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

// Maße in cm. Felder: key, Label, Pflicht?, Hilfe
const MEASURES = [
  ['height', 'Körpergröße', 1, 'Scheitel bis Boden'],
  ['neck', 'Halsumfang', 1, 'am Halsansatz'],
  ['shoulder', 'Schulterbreite', 1, 'Schulterpunkt zu Schulterpunkt, über den Rücken'],
  ['bust', 'Brustumfang', 1, 'stärkste Stelle, über die Brustpunkte'],
  ['underbust', 'Unterbrustumfang', 1, 'direkt unter der Brust'],
  ['waist', 'Taillenumfang', 1, 'schmalste Stelle'],
  ['hip', 'Hüftumfang', 1, 'stärkste Stelle über das Gesäß'],
  ['thigh', 'Oberschenkelumfang', 1, 'ganz oben am Bein'],
  ['backLen', 'Rückenlänge', 1, '7. Halswirbel bis Taille'],
  ['frontLen', 'Vordere Länge', 1, 'Halsgrube bis Taille'],
  ['bpDist', 'Brustpunktabstand', 1, 'von Brustpunkt zu Brustpunkt'],
  ['bpHeight', 'Halsgrube bis Brustpunkt', 0, 'senkrecht gemessen'],
  ['hipDepth', 'Hüfttiefe', 0, 'Taille bis Hüftlinie, senkrecht'],
];
const PRESETS = {
  frau: { height: 168, neck: 34, shoulder: 39, bust: 92, underbust: 77, waist: 72, hip: 98, thigh: 56, backLen: 41, frontLen: 35, bpDist: 18, bpHeight: 18, hipDepth: 20 },
  mann: { height: 180, neck: 39, shoulder: 46, bust: 100, underbust: 94, waist: 86, hip: 100, thigh: 56, backLen: 46, frontLen: 40, bpDist: 21, bpHeight: 18, hipDepth: 20 },
};

// Monotone kubische Interpolation (Fritsch-Carlson)
function monotone(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 3 * (d[i - 1] + d[i]) / ((2 + d[i] / d[i - 1]) * 1 + (1 + 2 * d[i - 1] / d[i]) * 1) * 1;
  // vereinfachte harmonische Steigung
  for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) m[i] = 2 / (1 / d[i - 1] + 1 / d[i]);
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// Konvexe Hülle (2D) und Umfang – so misst ein Maßband
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop(); return lo.concat(up);
}
const perim = (poly) => { let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += Math.hypot(a[0] - b[0], a[1] - b[1]); } return s; };

// ---------- Körpermodell ----------
// Torso: r(θ,y) um die y-Achse, θ=0 vorne (+z), θ=90° = linke Körperseite (+x). Taille bei y=0.
function buildBody(mIn) {
  const m = { ...PRESETS.frau, ...mIn };
  const rn = m.neck / (2 * Math.PI);
  const yB = m.frontLen - m.bpHeight;
  const cup = Math.max(0, m.bust - m.underbust);
  const yUB = yB - clamp(6 + 0.3 * cup, 6, 13);
  const yN = (m.frontLen + m.backLen) / 2;
  const yS = yN - 5.5;
  const yA = Math.min(yB + 7.5, yS - 3);
  const yH = -m.hipDepth;
  const yC = yH - 9;
  const yBot = yC - 4;
  const L = { yN, yS, yA, yB, yUB, yW: 0, yH, yC, yBot, yTop: yN + 9, rn };
  const sw = m.shoulder / 2;
  // Ebenen: [y, a(halbe Breite), bf(Tiefe vorn), bb(Tiefe hinten), Zielumfang|null]
  const lv = [
    [yBot, 0.45, 0.32, 0.36, null],
    [yC, 0.92, 0.56, 0.64, null],
    [yH, 1, 0.62, 0.78, m.hip],
    [0, 1, 0.66, 0.70, m.waist],
    [yUB, 1, 0.68, 0.70, m.underbust],
    [yB, 1, 0.70, 0.72, null], // Basis, Brust kommt als Wölbung dazu
    [yA, 1, 0.70, 0.74, null],
    [yS, sw, 0.45, 0.5, 'abs'],
    [yS + (yN - yS) * 0.45, lerp(rn * 1.15, sw, 0.8), 0.5, 0.5, 'abs'],
    [yS + (yN - yS) * 0.8, lerp(rn * 1.1, sw, 0.4), 0.55, 0.55, 'abs'],
    [yN, rn, 1, 1, m.neck],
    [yN + 9, rn * 0.95, 1, 1, 'abs'],
  ];
  // Startwerte für a aus Umfang (Ellipsenumfang nach Ramanujan)
  const ram = (a, b) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  const scl = (circ, kf, kb) => circ / ram(1, (kf + kb) / 2);
  const P = lv.map(([y, a, kf, kb, t]) => {
    if (t === 'abs') return { y, a, bf: a * kf, bb: a * kb, t: null };
    if (y === yH || y === 0 || y === yUB || y === yN) { const s = scl(t, kf, kb); return { y, a: s, bf: s * kf, bb: s * kb, t }; }
    return { y, a, kf, kb, bf: 0, bb: 0, t: null, rel: true };
  });
  const hipP = P[2], ubP = P[4];
  const setRel = () => {
    const base = Math.min(m.underbust * 1.03, m.bust);
    const s = scl(base, 0.7, 0.72);
    P[5].a = s; P[5].bf = s * 0.7; P[5].bb = s * 0.72;
    P[6].a = Math.max(lerp(s, sw * 0.86, 0.6), s * 0.98); P[6].bf = s * 0.7; P[6].bb = s * 0.74;
    P[7].bf = P[6].bf * 0.62; P[7].bb = P[6].bb * 0.72;
    P[1].a = hipP.a * 0.92; P[1].bf = hipP.a * 0.56; P[1].bb = hipP.a * 0.64;
    P[0].a = hipP.a * 0.45; P[0].bf = hipP.a * 0.32; P[0].bb = hipP.a * 0.36;
  };
  setRel();
  const body = { m, L, A: 0, P };
  const bust = { th: 0, sth: 0.3, A: 0 };
  let fa, ff, fb, ys;
  const rebuild = () => { ys = P.map((p) => p.y); fa = monotone(ys, P.map((p) => p.a)); ff = monotone(ys, P.map((p) => p.bf)); fb = monotone(ys, P.map((p) => p.bb)); };
  // Brustwölbung (zwei Gauß-Buckel)
  const bulge = (th, y) => {
    if (!bust.A) return 0;
    const dy = y - yB, sy = dy > 0 ? 9 : 5.5;
    const gy = Math.exp(-(dy * dy) / (2 * sy * sy));
    if (gy < 1e-4) return 0;
    const t = ((th + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    const g = (d) => Math.exp(-(d * d) / (2 * bust.sth * bust.sth));
    return bust.A * gy * (g(t - bust.th) + g(t + bust.th));
  };
  const rT = (th, y) => {
    const a = fa(y), b = Math.cos(th) >= 0 ? ff(y) : fb(y);
    const s = Math.sin(th), c = Math.cos(th);
    return a * b / Math.sqrt((b * s) ** 2 + (a * c) ** 2) + bulge(th, y);
  };
  const ring = (y, off = 0, n = 240) => { const pts = []; for (let i = 0; i < n; i++) { const th = (i / n) * 2 * Math.PI, r = rT(th, y) + off; pts.push([r * Math.sin(th), r * Math.cos(th)]); } return pts; };
  const circAt = (y, off = 0) => perim(hull(ring(y, off)));
  rebuild();
  // Brustpunkt-Winkel & Breite
  const fitBust = () => {
    const r0 = rT(0, yB);
    bust.th = Math.asin(clamp((m.bpDist / 2) / (r0 * 1.05), 0, 0.95));
    bust.sth = (0.3 * m.bpDist + 0.06 * cup + 2) / r0 * 0.75;
    let lo = 0, hi = 30;
    bust.A = 0;
    if (circAt(yB) >= m.bust) { bust.A = 0; return; }
    for (let i = 0; i < 40; i++) { bust.A = (lo + hi) / 2; if (circAt(yB) < m.bust) lo = bust.A; else hi = bust.A; }
  };
  // Iterativ alle Umfänge exakt treffen
  for (let it = 0; it < 4; it++) {
    for (const p of P) if (p.t) {
      for (let k = 0; k < 3; k++) { const c = circAt(p.y); const f = p.t / c; p.a *= f; p.bf *= f; p.bb *= f; rebuild(); }
    }
    setRel(); rebuild(); fitBust();
  }
  // Beine
  const rt = m.thigh / (2 * Math.PI);
  const aC = fa(yC);
  const tx = Math.max(rt * 0.85, aC - rt * 0.95);
  const thighs = [-1, 1].map((sgn) => ({ cx: sgn * tx, cz: 0.5, top: yC + 5, bot: yC - 38, r: (y) => rt * lerp(1, 0.78, clamp((yC - 3 - y) / 35, 0, 1)) }));
  Object.assign(body, { kind: 'puppe', rT, ring, circAt, bust, thighs, rt, fa, yTop: yN + 9 });
  body.surfs = {
    T: { ymin: yBot, ymax: yN + 9, c: () => [0, 0], r: rT, bottom: true },
    L: { ymin: thighs[1].bot, ymax: thighs[1].top, c: () => [thighs[1].cx, thighs[1].cz], r: (th, y) => thighs[1].r(y) },
    R: { ymin: thighs[0].bot, ymax: thighs[0].top, c: () => [thighs[0].cx, thighs[0].cz], r: (th, y) => thighs[0].r(y) },
  };
  body.check = [['Brust', circAt(yB), m.bust], ['Unterbrust', circAt(yUB), m.underbust], ['Taille', circAt(0), m.waist], ['Hüfte', circAt(yH), m.hip], ['Hals', circAt(yN), m.neck]];
  return body;
}

// Oberflächenpunkt auf einer Fläche (T = Torso, L/R = Oberschenkel): Höhenkarte r(θ, y) um eine Mittelachse c(y)
function surfPoint(body, s, th, y, off = 0) {
  const S = body.surfs[s], c = S.c(y), r = S.r(th, y) + off;
  return [c[0] + r * Math.sin(th), y, c[1] + r * Math.cos(th)];
}
function surfNormal(body, s, th, y) {
  const e = 0.02, h = 0.3;
  const p0 = surfPoint(body, s, th - e, y), p1 = surfPoint(body, s, th + e, y);
  const q0 = surfPoint(body, s, th, y - h), q1 = surfPoint(body, s, th, y + h);
  return v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(q1, q0)));
}
// Punkt aus dem Körper nach außen schieben (Vereinigung aller Flächen)
function pushOut(body, p, off) {
  let best = null, bd = Infinity;
  for (const S of Object.values(body.surfs)) {
    if (p[1] < S.ymin || p[1] > S.ymax) continue;
    const c = S.c(p[1]), dx = p[0] - c[0], dz = p[2] - c[1];
    const th = Math.atan2(dx, dz), r = Math.hypot(dx, dz), R = S.r(th, p[1]) + off;
    if (r >= R) continue;
    if (R - r < bd) { bd = R - r; best = [c[0] + R * Math.sin(th), p[1], c[1] + R * Math.cos(th)]; }
    // Schulterdach: oben liegt die Fläche oft näher als seitlich, dann nach oben schieben (Riemen liegt auf der Schulter)
    for (let dy = 0.25; dy < Math.min(bd, 6) && p[1] + dy <= S.ymax; dy += 0.25) {
      const c2 = S.c(p[1] + dy), r2 = Math.hypot(p[0] - c2[0], p[2] - c2[1]), th2 = Math.atan2(p[0] - c2[0], p[2] - c2[1]);
      if (r2 >= S.r(th2, p[1] + dy) + off) { if (dy < bd) { bd = dy; best = [p[0], p[1] + dy, p[2]]; } break; }
    }
    if (S.bottom && p[1] < S.ymin + 1.5) { const d = p[1] - (S.ymin - off); if (d >= 0 && d < bd) { bd = d; best = [p[0], S.ymin - off, p[2]]; } }
  }
  return best;
}
function project(body, p, off) {
  for (let k = 0; k < 4; k++) { const q = pushOut(body, p, off); if (!q) return p; p = q; }
  return p;
}

// Ebene Schlaufe (Gürtel, Halsband, Beinschlaufe): Maßband-Hülle auf Höhe y
function loopHull(body, s, y, off) {
  const S = body.surfs[s], c = S.c(y), pts = [];
  for (let i = 0; i < 360; i++) { const th = i / 360 * 2 * Math.PI, r = S.r(th, y) + off; pts.push([c[0] + r * Math.sin(th), c[1] + r * Math.cos(th)]); }
  const h = hull(pts);
  // nach Winkel sortiert, kumulierte Länge
  const items = h.map((q) => ({ q, th: (Math.atan2(q[0] - c[0], q[1] - c[1]) + 2 * Math.PI) % (2 * Math.PI) })).sort((a, b) => a.th - b.th);
  const cum = [0];
  for (let i = 1; i <= items.length; i++) { const a = items[i - 1].q, b = items[i % items.length].q; cum.push(cum[i - 1] + Math.hypot(a[0] - b[0], a[1] - b[1])); }
  const total = cum[items.length];
  const at = (th) => { // Bogenlänge ab θ=0 bis th und Punkt
    th = ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const n = items.length;
    let i = items.findIndex((it) => it.th > th); if (i < 0) i = n;
    const A = items[(i - 1 + n) % n], B = items[i % n];
    let a0 = A.th, a1 = B.th; if (i === 0) a0 -= 2 * Math.PI; if (i === n) a1 += 2 * Math.PI;
    const f = a1 > a0 ? clamp((th - a0) / (a1 - a0), 0, 1) : 0;
    const base = i === 0 ? cum[n - 1] - cum[n] : cum[i - 1];
    const len = base + f * Math.hypot(A.q[0] - B.q[0], A.q[1] - B.q[1]);
    return { len: (len + total) % total, p: [lerp(A.q[0], B.q[0], f), y, lerp(A.q[1], B.q[1], f)] };
  };
  return { total, at, items };
}

// Straffer Riemen zwischen festen Punkten: Polylinie entspannen + nach außen projizieren
function tautPath(body, pts, off) {
  // pts: Liste fixer Punkte (Anfang, Zwischenpunkte, Ende) als {p, s, th, y}
  let P = [], fixed = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const A = pts[k], B = pts[k + 1];
    const n = Math.max(4, Math.ceil(v3.len(v3.sub(A.p, B.p)) / 1.2));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      let q;
      let dth = B.th - A.th; if (dth > Math.PI) dth -= 2 * Math.PI; if (dth < -Math.PI) dth += 2 * Math.PI;
      if (A.s === B.s && body.surfs[A.s] && Math.abs(dth) < 150 * DEG) { // auf der Oberfläche interpolieren; fast gegenüber (Schritt): Sehne nach außen projizieren
        q = surfPoint(body, A.s, A.th + dth * t, lerp(A.y, B.y, t), off + 0.5);
      } else q = project(body, v3.add(A.p, v3.mul(v3.sub(B.p, A.p), t)), off);
      P.push(q); fixed.push(i === 0);
    }
  }
  P.push(pts[pts.length - 1].p); fixed.push(true);
  for (let it = 0; it < 220; it++) {
    const Q = P.slice();
    for (let i = 1; i < P.length - 1; i++) {
      if (fixed[i]) continue;
      const mid = v3.mul(v3.add(P[i - 1], P[i + 1]), 0.5);
      Q[i] = project(body, v3.add(P[i], v3.mul(v3.sub(mid, P[i]), 0.7)), off);
    }
    P = Q;
  }
  let len = 0; for (let i = 1; i < P.length; i++) len += v3.len(v3.sub(P[i], P[i - 1]));
  return { pts: P, len };
}

// ---------- Harnisch-Vorlagen ----------
// Knoten: {id, type:'ring'|'buckle', s:'T'|'L'|'R', th (Grad) oder bx (x-Abstand vorn in cm), ref (Höhenbezug), dy}
// Schlaufen: {id, name, s, ref, dy}; Knoten mit loop:id liegen darauf.
// Riemen: {name, a, b, via:[{s,th,ref,dy}]}
const SH = (side) => ({ s: 'T', th: side * 90, ref: 'ySh', dy: 0 });
const T = {};
T.bra = {
  name: 'Bra-Harness', hint: 'Halsband, V-Träger, Brust-X, Unterbrustband',
  loops: [{ id: 'col', name: 'Halsband', s: 'T', ref: 'yN', dy: 2 }, { id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }],
  nodes: [
    { id: 'cF', type: 'ring', loop: 'col', th: 0 }, { id: 'cB', type: 'buckle', loop: 'col', th: 180 },
    { id: 'btL', type: 'ring', s: 'T', bx: 1, ref: 'yB', dy: 9 }, { id: 'btR', type: 'ring', s: 'T', bx: -1, ref: 'yB', dy: 9 },
    { id: 'bc', type: 'ring', s: 'T', th: 0, ref: 'yB', dy: -2 },
    { id: 'uc', type: 'ring', loop: 'ubb', th: 0 }, { id: 'usL', type: 'ring', loop: 'ubb', th: 88 }, { id: 'usR', type: 'ring', loop: 'ubb', th: -88 },
    { id: 'uB', type: 'buckle', loop: 'ubb', th: 180 },
  ],
  straps: [
    { name: 'Halsträger', a: 'cF', b: 'btL', side: 'L' }, { name: 'Halsträger', a: 'cF', b: 'btR', side: 'R' },
    { name: 'Brust-X oben', a: 'btL', b: 'bc', side: 'L' }, { name: 'Brust-X oben', a: 'btR', b: 'bc', side: 'R' },
    { name: 'Seitenriemen', a: 'btL', b: 'usL', side: 'L' }, { name: 'Seitenriemen', a: 'btR', b: 'usR', side: 'R' },
    { name: 'Mittelsteg', a: 'bc', b: 'uc' },
  ],
};
T.cross = {
  name: 'Ring-Cross', hint: 'Halsband mit Seitenringen, X über die Brust',
  loops: [{ id: 'col', name: 'Halsband', s: 'T', ref: 'yN', dy: 2 }, { id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }],
  nodes: [
    { id: 'cL', type: 'ring', loop: 'col', th: 40 }, { id: 'cR', type: 'ring', loop: 'col', th: -40 }, { id: 'cB', type: 'buckle', loop: 'col', th: 180 },
    { id: 'oL', type: 'ring', s: 'T', th: 62, ref: 'yA', dy: 0 }, { id: 'oR', type: 'ring', s: 'T', th: -62, ref: 'yA', dy: 0 },
    { id: 'x', type: 'ring', s: 'T', th: 0, ref: 'yB', dy: -3 },
    { id: 'lL', type: 'ring', loop: 'ubb', th: 78 }, { id: 'lR', type: 'ring', loop: 'ubb', th: -78 }, { id: 'uB', type: 'buckle', loop: 'ubb', th: 180 },
  ],
  straps: [
    { name: 'Halsriemen', a: 'cL', b: 'oL', side: 'L' }, { name: 'Halsriemen', a: 'cR', b: 'oR', side: 'R' },
    { name: 'Kreuz oben', a: 'oL', b: 'x', side: 'L' }, { name: 'Kreuz oben', a: 'oR', b: 'x', side: 'R' },
    { name: 'Kreuz unten', a: 'x', b: 'lL', side: 'L' }, { name: 'Kreuz unten', a: 'x', b: 'lR', side: 'R' },
    { name: 'Seitenriemen', a: 'oL', b: 'lL', side: 'L' }, { name: 'Seitenriemen', a: 'oR', b: 'lR', side: 'R' },
  ],
};
T.body = {
  name: 'Bodyharness', hint: 'Schulterträger, Brustringe, Taille und Hüfte',
  loops: [{ id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }, { id: 'wb', name: 'Taillengurt', s: 'T', ref: 'yW', dy: 0 }, { id: 'hb', name: 'Hüftgurt', s: 'T', ref: 'yH', dy: 0 }],
  nodes: [
    { id: 'btL', type: 'ring', s: 'T', bx: 1, ref: 'yB', dy: 9 }, { id: 'btR', type: 'ring', s: 'T', bx: -1, ref: 'yB', dy: 9 },
    { id: 'bc', type: 'ring', s: 'T', th: 0, ref: 'yB', dy: -2 },
    { id: 'bk', type: 'ring', s: 'T', th: 180, ref: 'yA', dy: 0 },
    { id: 'uc', type: 'ring', loop: 'ubb', th: 0 }, { id: 'usL', type: 'ring', loop: 'ubb', th: 88 }, { id: 'usR', type: 'ring', loop: 'ubb', th: -88 }, { id: 'ubk', type: 'ring', loop: 'ubb', th: 180 },
    { id: 'wF', type: 'ring', loop: 'wb', th: 0 }, { id: 'wL', type: 'ring', loop: 'wb', th: 95 }, { id: 'wR', type: 'ring', loop: 'wb', th: -95 }, { id: 'wB', type: 'buckle', loop: 'wb', th: 180 },
    { id: 'hL', type: 'ring', loop: 'hb', th: 95 }, { id: 'hR', type: 'ring', loop: 'hb', th: -95 }, { id: 'hB', type: 'buckle', loop: 'hb', th: 180 },
  ],
  straps: [
    { name: 'Schulterträger', a: 'btL', b: 'bk', via: [SH(1)], side: 'L' }, { name: 'Schulterträger', a: 'btR', b: 'bk', via: [SH(-1)], side: 'R' },
    { name: 'Brust-X oben', a: 'btL', b: 'bc', side: 'L' }, { name: 'Brust-X oben', a: 'btR', b: 'bc', side: 'R' },
    { name: 'Seitenriemen', a: 'btL', b: 'usL', side: 'L' }, { name: 'Seitenriemen', a: 'btR', b: 'usR', side: 'R' },
    { name: 'Mittelsteg', a: 'bc', b: 'uc' }, { name: 'Bauchsteg', a: 'uc', b: 'wF' }, { name: 'Rückensteg', a: 'bk', b: 'ubk' },
    { name: 'Flankensteg', a: 'wL', b: 'hL', side: 'L' }, { name: 'Flankensteg', a: 'wR', b: 'hR', side: 'R' },
  ],
};
T.full = JSON.parse(JSON.stringify(T.body));
Object.assign(T.full, { name: 'Ganzkörper', hint: 'Bodyharness mit Beinschlaufen' });
T.full.loops.push({ id: 'lgL', name: 'Beinschlaufe', s: 'L', ref: 'yC', dy: -7, side: 'L' }, { id: 'lgR', name: 'Beinschlaufe', s: 'R', ref: 'yC', dy: -7, side: 'R' });
T.full.nodes.push(
  { id: 'gL', type: 'ring', loop: 'lgL', th: 10 }, { id: 'gR', type: 'ring', loop: 'lgR', th: -10 },
  { id: 'gbL', type: 'buckle', loop: 'lgL', th: 100 }, { id: 'gbR', type: 'buckle', loop: 'lgR', th: -100 },
  { id: 'hF', type: 'ring', loop: 'hb', th: 0 },
);
T.full.straps.push({ name: 'Beinsteg', a: 'hL', b: 'gL', side: 'L' }, { name: 'Beinsteg', a: 'hR', b: 'gR', side: 'R' });

// ---- Vorlagen nach gängigen Handelsmodellen (eigene Namen, Riemenführung nachempfunden) ----
const UA = (side, dy = -3) => ({ s: 'T', th: side * 100, ref: 'yA', dy }); // unter dem Arm durch
const ring = (id, o) => ({ id, type: 'ring', ...o }), buckle = (id, o) => ({ id, type: 'buckle', ...o });
const pair = (name, a, b, extra = {}) => [{ name, a: a + 'L', b: b + 'L', side: 'L', ...extra, via: extra.via && extra.via(1) }, { name, a: a + 'R', b: b + 'R', side: 'R', ...extra, via: extra.via && extra.via(-1) }];
// Bogen um den Brustpunkt: Zwischenpunkte für straffe Riemen (rIn zur Mitte hin, rOut nach außen, ry senkrecht)
const cupArc = (sd, angles, rIn = 8, rOut = 6.5, ry = 7) => angles.map((a) => { const c = Math.cos(a * DEG); return { s: 'T', bx: sd * (1 + c * (c < 0 ? rIn : rOut) / 9), ref: 'yB', dy: ry * Math.sin(a * DEG) }; });
const COLLAR = { id: 'col', name: 'Halsband', s: 'T', ref: 'yN', dy: 2 };
const loopLR = (id, name, ref, dy) => [{ id: id + 'L', name, s: 'L', ref, dy, side: 'L' }, { id: id + 'R', name, s: 'R', ref, dy, side: 'R' }];

T.halsKreuz = {
  name: 'Halsband-Kreuz', group: 'Vorbilder', hint: 'breites Halsband, Halsträger, Ring-X, Doppelband',
  loops: [COLLAR, { id: 'ub1', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: 0 }, { id: 'ub2', name: 'Unterbrustband unten', s: 'T', ref: 'yUB', dy: -3.5 }],
  nodes: [ring('cL', { loop: 'col', th: 45 }), ring('cR', { loop: 'col', th: -45 }), buckle('cB', { loop: 'col', th: 180 }),
    ring('oL', { s: 'T', th: 52, ref: 'yB', dy: 10 }), ring('oR', { s: 'T', th: -52, ref: 'yB', dy: 10 }),
    ring('x', { s: 'T', th: 0, ref: 'yUB', dy: 3 }),
    ring('sL', { loop: 'ub1', th: 82 }), ring('sR', { loop: 'ub1', th: -82 }), ring('vL', { loop: 'ub2', th: 38 }), ring('vR', { loop: 'ub2', th: -38 }),
    buckle('b1', { loop: 'ub1', th: 180 }), buckle('b2', { loop: 'ub2', th: 180 }),
    ring('s2L', { loop: 'ub2', th: 82 }), ring('s2R', { loop: 'ub2', th: -82 })],
  straps: [...pair('Halsträger', 'c', 'o'), ...pair('Brustriemen innen', 'o', 'x').map((q) => ({ ...q, b: 'x' })), ...pair('Seitenriemen', 'o', 's'),
    ...pair('Kreuz unten', 'x', 'v').map((q) => ({ ...q, a: 'x' })), ...pair('Seitensteg', 's', 's2')],
};
T.rueckenX = {
  name: 'Rücken-X-Träger', hint: 'Träger vom Taillenring vorn über die Schultern, X mit Ring auf dem Rücken, Taillengurt',
  loops: [{ id: 'wb', name: 'Taillengurt', s: 'T', ref: 'yW', dy: 0 }],
  nodes: [ring('lo', { loop: 'wb', th: 0, d: 30 }), ring('kL', { loop: 'wb', th: 140 }), ring('kR', { loop: 'wb', th: -140 }), buckle('wB', { loop: 'wb', th: 75 }),
    ring('bk', { s: 'T', th: 180, ref: 'yA', dy: -4, d: 30 })],
  straps: [...pair('Träger vorn', 'lo', 'bk', { via: (sd) => [{ s: 'T', bx: sd * 0.35, ref: 'yUB', dy: 3 }, { s: 'T', bx: sd * 0.95, ref: 'yB', dy: 9 }, SH(sd)] }).map((q) => ({ ...q, a: 'lo', b: 'bk' })),
    { name: 'Rücken-X unten', a: 'bk', b: 'kR', side: 'R' }, { name: 'Rücken-X unten', a: 'bk', b: 'kL', side: 'L' }],
};
T.herzring = {
  name: 'Herzring-Body', group: 'Vorbilder', hint: 'Neckholder-X, Brustrahmen, Unterbrust- und Taillenband, Strumpfbänder, Kette',
  loops: [COLLAR, { id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }, { id: 'wb', name: 'Taillenband', s: 'T', ref: 'yW', dy: 0 }, ...loopLR('lg', 'Strumpfband', 'yC', -14)],
  nodes: [ring('cL', { loop: 'col', th: 30 }), ring('cR', { loop: 'col', th: -30 }), buckle('cB', { loop: 'col', th: 180 }),
    ring('btL', { s: 'T', bx: 1.6, ref: 'yB', dy: 7 }), ring('btR', { s: 'T', bx: -1.6, ref: 'yB', dy: 7 }), ring('bc', { s: 'T', th: 0, ref: 'yB', dy: 0 }),
    ring('usL', { loop: 'ubb', th: 75 }), ring('usR', { loop: 'ubb', th: -75 }), ring('uc', { loop: 'ubb', th: 0 }), buckle('uB', { loop: 'ubb', th: 180 }),
    ring('wF', { loop: 'wb', th: 0 }), ring('wL', { loop: 'wb', th: 75 }), ring('wR', { loop: 'wb', th: -75 }), buckle('wB', { loop: 'wb', th: 180 }),
    buckle('gL', { loop: 'lgL', th: 90 }), buckle('gR', { loop: 'lgR', th: -90 })],
  straps: [{ name: 'Neckholder-X', a: 'cL', b: 'btR', side: 'R' }, { name: 'Neckholder-X', a: 'cR', b: 'btL', side: 'L' },
    ...pair('Brustrahmen außen', 'bt', 'us'), ...pair('Brustrahmen innen', 'bt', 'bc').map((q) => ({ ...q, b: 'bc' })),
    { name: 'Mittelsteg', a: 'bc', b: 'uc' }, { name: 'Bauchsteg', a: 'uc', b: 'wF' }, ...pair('Seitensteg', 'us', 'w'),
    { name: 'Zierkette', a: 'wL', b: 'wR', chain: true, via: [{ s: 'T', th: 0, ref: 'yW', dy: -6 }] }],
};
T.schleife = {
  name: 'Schleifen-Body', group: 'Vorbilder', hint: 'Halsband, Mittelsteg, Taillenband, V zu den Beinschlaufen',
  loops: [COLLAR, { id: 'wb', name: 'Taillenband', s: 'T', ref: 'yW', dy: -2 }, ...loopLR('lg', 'Beinschlaufe', 'yC', -5)],
  nodes: [ring('cF', { loop: 'col', th: 0 }), buckle('cB', { loop: 'col', th: 180 }), ring('wF', { loop: 'wb', th: 0 }), buckle('wB', { loop: 'wb', th: 180 }),
    ring('gL', { loop: 'lgL', th: -20 }), ring('gR', { loop: 'lgR', th: 20 }), buckle('gbL', { loop: 'lgL', th: 100 }), buckle('gbR', { loop: 'lgR', th: -100 })],
  straps: [{ name: 'Mittelsteg', a: 'cF', b: 'wF', via: [{ s: 'T', th: 0, ref: 'yB', dy: 0 }] }, { name: 'Beinsteg', a: 'wF', b: 'gL', side: 'L' }, { name: 'Beinsteg', a: 'wF', b: 'gR', side: 'R' }],
};
T.oring = {
  name: 'O-Ring-Body', hint: 'Neckholder zum Brustring, runde Cups, unter den Armen Gurt um den Rücken mit Steg zum Halsband, Taille, Strapse',
  loops: [COLLAR, { id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }, { id: 'wb', name: 'Taillenband', s: 'T', ref: 'yW', dy: 0 }, ...loopLR('lg', 'Strumpfband', 'yC', -14)],
  nodes: [ring('cL', { loop: 'col', th: 25 }), ring('cR', { loop: 'col', th: -25 }), ring('cK', { loop: 'col', th: 180 }), buckle('cB', { loop: 'col', th: 120 }),
    ring('sc', { s: 'T', th: 0, ref: 'yB', dy: 5, d: 30 }), ring('bsL', { loop: 'ubb', th: 62 }), ring('bsR', { loop: 'ubb', th: -62 }), ring('uc', { loop: 'ubb', th: 0 }), buckle('uB', { loop: 'ubb', th: 180 }),
    ring('aL', { s: 'T', th: 98, ref: 'yA', dy: -5 }), ring('aR', { s: 'T', th: -98, ref: 'yA', dy: -5 }), ring('kb', { s: 'T', th: 180, ref: 'yA', dy: -5, d: 30 }),
    ring('wF', { loop: 'wb', th: 0 }), ring('wL', { loop: 'wb', th: 60 }), ring('wR', { loop: 'wb', th: -60 }), buckle('wB', { loop: 'wb', th: 180 }),
    ring('gL', { loop: 'lgL', th: 30 }), ring('gR', { loop: 'lgR', th: -30 }), buckle('gbL', { loop: 'lgL', th: 120 }), buckle('gbR', { loop: 'lgR', th: -120 })],
  straps: [...pair('Neckholder', 'c', 'sc').map((q) => ({ ...q, b: 'sc' })),
    ...pair('Cup-Rahmen', 'sc', 'bs', { via: (sd) => cupArc(sd, [150, 125, 100, 75, 50, 25, 0, -20], 8, 7, 8) }).map((q) => ({ ...q, a: 'sc' })),
    ...pair('Seitensteg', 'bs', 'a'), ...pair('Rückengurt', 'a', 'kb').map((q) => ({ ...q, b: 'kb' })), { name: 'Rückensteg', a: 'kb', b: 'cK' },
    { name: 'Mittelsteg', a: 'sc', b: 'uc' }, { name: 'Bauchsteg', a: 'uc', b: 'wF' }, ...pair('Strapsband', 'w', 'g')],
};
T.oringDreieck = JSON.parse(JSON.stringify(T.oring));
Object.assign(T.oringDreieck, { name: 'O-Ring-Body Dreieck', hint: 'wie O-Ring-Body, aber von unter den Armen direkt schräg zum Halsband (Dreieck auf dem Rücken)' });
T.oringDreieck.nodes = T.oringDreieck.nodes.filter((n) => n.id !== 'kb');
T.oringDreieck.straps = T.oringDreieck.straps.filter((q) => !['Rückengurt', 'Rückensteg'].includes(q.name)).concat(pair('Rückendreieck', 'a', 'cK').map((q) => ({ ...q, b: 'cK' })));
T.yGurt = {
  name: 'Y-Brustgurt', group: 'Vorbilder', hint: 'Y vorn und hinten, Brustgurt mit Schnalle',
  loops: [{ id: 'cb', name: 'Brustgurt', s: 'T', ref: 'yUB', dy: 2 }],
  nodes: [ring('fr', { s: 'T', th: 0, ref: 'yA', dy: 6 }), ring('bk', { s: 'T', th: 180, ref: 'yA', dy: 4 }),
    ring('cF', { loop: 'cb', th: 0 }), ring('cK', { loop: 'cb', th: 180 }), buckle('cS', { loop: 'cb', th: -95 })],
  straps: [{ name: 'Schulterträger', a: 'fr', b: 'bk', via: [SH(1)], side: 'L' }, { name: 'Schulterträger', a: 'fr', b: 'bk', via: [SH(-1)], side: 'R' },
    { name: 'Steg vorn', a: 'fr', b: 'cF' }, { name: 'Steg hinten', a: 'bk', b: 'cK' }],
};
T.kettenY = {
  name: 'Ketten-Y', group: 'Vorbilder', hint: 'Schulterträger mit Kettenverbindung, Steg, X auf dem Rücken',
  loops: [{ id: 'cb', name: 'Brustgurt', s: 'T', ref: 'yUB', dy: 0 }],
  nodes: [ring('uL', { s: 'T', th: 28, ref: 'yA', dy: 7 }), ring('uR', { s: 'T', th: -28, ref: 'yA', dy: 7 }), ring('cr', { s: 'T', th: 0, ref: 'yA', dy: 2 }),
    ring('cF', { loop: 'cb', th: 0 }), ring('kL', { loop: 'cb', th: -150 }), ring('kR', { loop: 'cb', th: 150 }), buckle('cS', { loop: 'cb', th: 40 })],
  straps: [{ name: 'Schulterträger (hinten gekreuzt)', a: 'uL', b: 'kL', via: [SH(1)], side: 'L' }, { name: 'Schulterträger (hinten gekreuzt)', a: 'uR', b: 'kR', via: [SH(-1)], side: 'R' },
    ...pair('Kette', 'u', 'cr', { chain: true }).map((q) => ({ ...q, b: 'cr' })), { name: 'Steg vorn', a: 'cr', b: 'cF' }],
};
T.kettenSchmuck = {
  name: 'Ketten-Brustschmuck', group: 'Vorbilder', hint: 'Lederträger über die Schultern, gekreuzte Ketten',
  loops: [],
  nodes: [ring('fL', { s: 'T', th: 38, ref: 'yA', dy: 0 }), ring('fR', { s: 'T', th: -38, ref: 'yA', dy: 0 }), ring('bL', { s: 'T', th: 145, ref: 'yA', dy: 0 }), ring('bR', { s: 'T', th: -145, ref: 'yA', dy: 0 })],
  straps: [...pair('Schulterträger', 'f', 'b', { via: (sd) => [SH(sd)] }),
    { name: 'Kette vorn gekreuzt', a: 'fL', b: 'bR', chain: true, via: [{ s: 'T', th: -20, ref: 'yUB', dy: 0 }, UA(-1, -6)] },
    { name: 'Kette vorn gekreuzt', a: 'fR', b: 'bL', chain: true, via: [{ s: 'T', th: 20, ref: 'yUB', dy: 0 }, UA(1, -6)] }],
};
T.offen = {
  name: 'Offener Body', group: 'Vorbilder', hint: 'Träger, Brust-X, Cup-Rahmen, Mittelsteg, tiefer Hüftgurt, Schrittring',
  loops: [{ id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }, { id: 'hb', name: 'Hüftgurt', s: 'T', ref: 'yH', dy: 5 }],
  nodes: [ring('btL', { s: 'T', bx: 1.4, ref: 'yB', dy: 8 }), ring('btR', { s: 'T', bx: -1.4, ref: 'yB', dy: 8 }), ring('x', { s: 'T', th: 0, ref: 'yB', dy: -2 }),
    ring('usL', { loop: 'ubb', th: 80 }), ring('usR', { loop: 'ubb', th: -80 }), ring('ubL', { loop: 'ubb', th: 145 }), ring('ubR', { loop: 'ubb', th: -145 }), ring('uc', { loop: 'ubb', th: 0 }), buckle('uB', { loop: 'ubb', th: 180 }),
    ring('hF', { loop: 'hb', th: 0 }), ring('hL', { loop: 'hb', th: 140 }), ring('hR', { loop: 'hb', th: -140 }), buckle('hB', { loop: 'hb', th: 180 }),
    ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 3 })],
  straps: [...pair('Träger', 'bt', 'ub', { via: (sd) => [SH(sd)] }), ...pair('Brust-X', 'bt', 'x').map((q) => ({ ...q, b: 'x' })), ...pair('Cup-Rahmen', 'bt', 'us'),
    { name: 'Mittelsteg', a: 'x', b: 'uc' }, { name: 'Bauchsteg', a: 'uc', b: 'hF' }, { name: 'Schrittsteg', a: 'hF', b: 'cr' }, ...pair('Schrittriemen', 'cr', 'h').map((q) => ({ ...q, a: 'cr' }))],
};
T.doppelsteg = JSON.parse(JSON.stringify(T.offen));
Object.assign(T.doppelsteg, { name: 'Doppelsteg-Body', hint: 'wie Offener Body, doppelter Mittelsteg, zweiter Hüftgurt' });
T.doppelsteg.loops.push({ id: 'hb2', name: 'Hüftgurt unten', s: 'T', ref: 'yH', dy: 1 });
T.doppelsteg.nodes = T.doppelsteg.nodes.filter((n) => n.id !== 'uc' && n.id !== 'hF').concat([ring('ucL', { loop: 'ubb', th: 10 }), ring('ucR', { loop: 'ubb', th: -10 }), ring('hFL', { loop: 'hb', th: 10 }), ring('hFR', { loop: 'hb', th: -10 }), ring('h2L', { loop: 'hb2', th: 90 }), ring('h2R', { loop: 'hb2', th: -90 }), buckle('h2B', { loop: 'hb2', th: 180 })]);
T.doppelsteg.straps = T.doppelsteg.straps.filter((q) => !['Mittelsteg', 'Bauchsteg', 'Schrittsteg'].includes(q.name)).concat([
  { name: 'Mittelsteg', a: 'x', b: 'ucL', side: 'L' }, { name: 'Mittelsteg', a: 'x', b: 'ucR', side: 'R' }, ...pair('Bauchsteg', 'uc', 'hF'), ...pair('Schrittsteg', 'hF', 'cr').map((q) => ({ ...q, b: 'cr' }))]);
T.kaefig = {
  name: 'Käfig-Neckholder', group: 'Vorbilder', hint: 'Halsband mit Käfigriemen zum Brustband, gekreuzter Doppelgurt',
  loops: [COLLAR, { id: 'tb', name: 'Brustansatzband', s: 'T', ref: 'yB', dy: 6 }, { id: 'w1', name: 'Taillengurt oben', s: 'T', ref: 'yW', dy: 1 }, { id: 'w2', name: 'Taillengurt unten', s: 'T', ref: 'yW', dy: -5 }],
  nodes: [ring('c0', { loop: 'col', th: 0 }), ring('c1L', { loop: 'col', th: 40 }), ring('c1R', { loop: 'col', th: -40 }), ring('c2L', { loop: 'col', th: 80 }), ring('c2R', { loop: 'col', th: -80 }), buckle('cB', { loop: 'col', th: 180 }),
    ring('t0', { loop: 'tb', th: 0 }), ring('t1L', { loop: 'tb', th: 28 }), ring('t1R', { loop: 'tb', th: -28 }), ring('t2L', { loop: 'tb', th: 62 }), ring('t2R', { loop: 'tb', th: -62 }), buckle('tB', { loop: 'tb', th: 180 }),
    ring('a1L', { loop: 'w1', th: 50 }), ring('a1R', { loop: 'w1', th: -50 }), buckle('w1B', { loop: 'w1', th: 180 }), ring('a2L', { loop: 'w2', th: 15 }), ring('a2R', { loop: 'w2', th: -15 }), buckle('w2B', { loop: 'w2', th: 180 })],
  straps: [{ name: 'Käfigsteg Mitte', a: 'c0', b: 't0' }, ...pair('Käfigsteg innen', 'c1', 't1'), ...pair('Käfigsteg außen', 'c2', 't2'),
    { name: 'Gurtkreuz', a: 'a1L', b: 'a2R', side: 'R' }, { name: 'Gurtkreuz', a: 'a1R', b: 'a2L', side: 'L' }],
};

// ---- weitere Vorbilder (Damen-Harnische aus Shop- und eBay-Suche; eigene Namen) ----
const CH = (o) => ({ chain: true, ...o });
const P = (s, th, ref, dy, extra) => ({ s, th, ref, dy, ...extra });
T.kettenBody = {
  name: 'Ketten-Body', hint: 'nur Kette: Halskette, Ring-X über der Brust, Mittelstrang zum Schritt, Hüftbögen',
  loops: [{ id: 'col', name: 'Halskette', s: 'T', ref: 'yN', dy: 1, chain: true }],
  nodes: [ring('cL', { loop: 'col', th: 35, d: 12 }), ring('cR', { loop: 'col', th: -35, d: 12 }), ring('cK', { loop: 'col', th: 180, d: 12 }),
    ring('btL', { s: 'T', bx: 1.5, ref: 'yB', dy: 8, d: 15 }), ring('btR', { s: 'T', bx: -1.5, ref: 'yB', dy: 8, d: 15 }), ring('m', { s: 'T', th: 0, ref: 'yB', dy: -1, d: 18 }),
    ring('usL', { s: 'T', th: 62, ref: 'yUB', dy: -1, d: 15 }), ring('usR', { s: 'T', th: -62, ref: 'yUB', dy: -1, d: 15 }), ring('uc', { s: 'T', th: 0, ref: 'yUB', dy: -2, d: 15 }),
    ring('wF', { s: 'T', th: 0, ref: 'yW', dy: -4, d: 18 }), ring('hL', { s: 'T', th: 85, ref: 'yH', dy: 4, d: 15 }), ring('hR', { s: 'T', th: -85, ref: 'yH', dy: 4, d: 15 }), ring('bk', { s: 'T', th: 180, ref: 'yW', dy: 0, d: 15 }),
    ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 3, d: 15 })],
  straps: [CH({ name: 'Kette Hals–Brust', a: 'cL', b: 'btL', side: 'L' }), CH({ name: 'Kette Hals–Brust', a: 'cR', b: 'btR', side: 'R' }),
    ...pair('Kette Brust-X oben', 'bt', 'm', { chain: true }).map((q) => ({ ...q, b: 'm' })), ...pair('Kette Cup außen', 'bt', 'us', { chain: true }),
    ...pair('Kette Brust-X unten', 'm', 'us', { chain: true }).map((q) => ({ ...q, a: 'm' })), CH({ name: 'Kette Mittelstrang', a: 'm', b: 'uc' }), CH({ name: 'Kette Mittelstrang', a: 'uc', b: 'wF' }),
    ...pair('Kette Flanke', 'us', 'h', { chain: true }), ...pair('Kette Hüftbogen', 'h', 'wF', { chain: true, sag: 6 }).map((q) => ({ ...q, b: 'wF' })),
    CH({ name: 'Kette Schritt', a: 'wF', b: 'cr' }), ...pair('Kette Rückenbogen', 'h', 'bk', { chain: true }).map((q) => ({ ...q, b: 'bk' })), CH({ name: 'Kette Nacken–Rücken', a: 'cK', b: 'bk' })],
};
T.strapsStern = {
  name: 'Strapsgürtel-Stern', hint: 'Neckholder, offene Cups, Taillen- und Hüftband mit Sternkreuz, vier Strapse',
  loops: [{ id: 'col', name: 'Halsband', s: 'T', ref: 'yN', dy: 1, w: 12 }, { id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1, w: 12 },
    { id: 'wb', name: 'Taillenband', s: 'T', ref: 'yW', dy: -2, w: 15 }, { id: 'hb', name: 'Hüftband', s: 'T', ref: 'yH', dy: 4, w: 15 }, ...loopLR('lg', 'Strumpfrand (Strumpf)', 'yC', -16).map((l) => ({ ...l, ghost: true }))],
  nodes: [ring('cL', { loop: 'col', th: 30, d: 15 }), ring('cR', { loop: 'col', th: -30, d: 15 }), buckle('cB', { loop: 'col', th: 180 }),
    ring('tL', { s: 'T', bx: 1.4, ref: 'yB', dy: 8, d: 15 }), ring('tR', { s: 'T', bx: -1.4, ref: 'yB', dy: 8, d: 15 }), ring('mc', { s: 'T', th: 0, ref: 'yB', dy: -3, d: 15 }),
    ring('uL', { loop: 'ubb', th: 70, d: 15 }), ring('uR', { loop: 'ubb', th: -70, d: 15 }), ring('uc', { loop: 'ubb', th: 0, d: 15 }), buckle('uB', { loop: 'ubb', th: 180 }),
    ring('w1L', { loop: 'wb', th: 45, d: 15 }), ring('w1R', { loop: 'wb', th: -45, d: 15 }), ring('w2L', { loop: 'wb', th: 100, d: 15 }), ring('w2R', { loop: 'wb', th: -100, d: 15 }), buckle('wB', { loop: 'wb', th: 180 }),
    ring('h0', { loop: 'hb', th: 0, d: 15 }), ring('h1L', { loop: 'hb', th: 35, d: 15 }), ring('h1R', { loop: 'hb', th: -35, d: 15 }), ring('h2L', { loop: 'hb', th: 150, d: 15 }), ring('h2R', { loop: 'hb', th: -150, d: 15 }), buckle('hB', { loop: 'hb', th: 180 }),
    { id: 'gfL', type: 'clip', loop: 'lgL', th: 0 }, { id: 'gfR', type: 'clip', loop: 'lgR', th: 0 }, { id: 'gbL', type: 'clip', loop: 'lgL', th: 170 }, { id: 'gbR', type: 'clip', loop: 'lgR', th: -170 }],
  straps: [...pair('Neckholder', 'c', 't', { w: 12 }), ...pair('Cup oben', 't', 'mc', { w: 12 }).map((q) => ({ ...q, b: 'mc' })), ...pair('Cup außen', 't', 'u', { w: 12 }),
    { name: 'Mittelsteg', a: 'mc', b: 'uc', w: 12 }, ...pair('Seitensteg', 'u', 'w1', { w: 12 }),
    { name: 'Sternkreuz', a: 'w1L', b: 'h1R', side: 'R', w: 12 }, { name: 'Sternkreuz', a: 'w1R', b: 'h1L', side: 'L', w: 12 }, { name: 'Sternsteg', a: 'w1L', b: 'h0', side: 'L', w: 12 }, { name: 'Sternsteg', a: 'w1R', b: 'h0', side: 'R', w: 12 },
    ...pair('Flankensteg', 'w2', 'h1', { w: 12 }), ...pair('Straps vorn', 'h1', 'gf', { w: 12 }), ...pair('Straps hinten', 'h2', 'gb', { w: 12 })],
};
T.riemenBikini = {
  name: 'Riemen-Bikini', hint: 'Träger zum Unterbrustband mit Schnalle vorn, Hüftgurt mit Käfig im Schritt',
  loops: [{ id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: 0 }, { id: 'hb', name: 'Hüftgurt', s: 'T', ref: 'yC', dy: 9 }],
  nodes: [buckle('uS', { loop: 'ubb', th: 0 }), ring('fL', { loop: 'ubb', th: 30 }), ring('fR', { loop: 'ubb', th: -30 }), ring('kL', { loop: 'ubb', th: 155 }), ring('kR', { loop: 'ubb', th: -155 }),
    ring('hF', { loop: 'hb', th: 0 }), ring('hL', { loop: 'hb', th: 28 }), ring('hR', { loop: 'hb', th: -28 }), buckle('hB', { loop: 'hb', th: 180 }),
    { id: 'qL', type: 'rivet', s: 'T', th: 14, ref: 'yC', dy: 4.5 }, { id: 'qR', type: 'rivet', s: 'T', th: -14, ref: 'yC', dy: 4.5 }, { id: 'qM', type: 'rivet', s: 'T', th: 0, ref: 'yC', dy: 4.5 }, ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 0.5 })],
  straps: [...pair('Träger', 'f', 'k', { via: (sd) => [SH(sd)] }), ...pair('Käfig seitlich', 'h', 'q'), { name: 'Käfig quer', a: 'qL', b: 'qM', side: 'L' }, { name: 'Käfig quer', a: 'qR', b: 'qM', side: 'R' },
    { name: 'Käfig Mitte', a: 'hF', b: 'qM' }, { name: 'Schrittsteg', a: 'qM', b: 'cr' }, ...pair('Schrittriemen', 'q', 'cr').map((q) => ({ ...q, b: 'cr' }))],
};
T.kettenBikini = {
  name: 'Ketten-Bikini', hint: 'Kettentop mit Ringreihe unter der Brust, Hüftkette mit Ringen und Schrittkette',
  loops: [{ id: 'col', name: 'Halskette', s: 'T', ref: 'yN', dy: 0, chain: true }, { id: 'ubb', name: 'Unterbrustkette', s: 'T', ref: 'yUB', dy: 0, chain: true }, { id: 'hb', name: 'Hüftkette', s: 'T', ref: 'yH', dy: 7, chain: true }],
  nodes: [ring('cL', { loop: 'col', th: 40, d: 12 }), ring('cR', { loop: 'col', th: -40, d: 12 }),
    ring('u0', { loop: 'ubb', th: 0, d: 18 }), ring('u1L', { loop: 'ubb', th: 25, d: 15 }), ring('u1R', { loop: 'ubb', th: -25, d: 15 }), ring('u2L', { loop: 'ubb', th: 55, d: 15 }), ring('u2R', { loop: 'ubb', th: -55, d: 15 }),
    ring('tL', { s: 'T', bx: 1.6, ref: 'yB', dy: 7, d: 12 }), ring('tR', { s: 'T', bx: -1.6, ref: 'yB', dy: 7, d: 12 }),
    ring('h0', { loop: 'hb', th: 0, d: 18 }), ring('h1L', { loop: 'hb', th: 20, d: 15 }), ring('h1R', { loop: 'hb', th: -20, d: 15 }), ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 2, d: 12 })],
  straps: [...pair('Kette Hals–Cup', 'c', 't', { chain: true }), ...pair('Kette Cup innen', 't', 'u1', { chain: true, sag: 1.5 }), ...pair('Kette Cup außen', 't', 'u2', { chain: true, sag: 1.5 }),
    ...pair('Kette Bogen unter Brust', 'u1', 'u2', { chain: true, sag: 2.5 }), ...pair('Kette Hüftbogen', 'h1', 'h0', { chain: true, sag: 3 }).map((q) => ({ ...q, b: 'h0' })), { name: 'Kette Schritt', a: 'h0', b: 'cr', chain: true }],
};
T.kettenLeiter = {
  name: 'Ketten-Leiter', hint: 'Neckholder aus Kette, Ringsäule vorn mit waagrechten Kettenbögen, Kettenslip',
  loops: [{ id: 'col', name: 'Halskette', s: 'T', ref: 'yN', dy: 0, chain: true }, { id: 'ubb', name: 'Unterbrustkette', s: 'T', ref: 'yUB', dy: -1, chain: true }, { id: 'hb', name: 'Hüftkette', s: 'T', ref: 'yH', dy: 6, chain: true }],
  nodes: [ring('cL', { loop: 'col', th: 45, d: 12 }), ring('cR', { loop: 'col', th: -45, d: 12 }), ring('r1', { s: 'T', th: 0, ref: 'yA', dy: 2, d: 18 }), ring('r2', { s: 'T', th: 0, ref: 'yB', dy: 4, d: 18 }), ring('r3', { s: 'T', th: 0, ref: 'yB', dy: -3, d: 18 }),
    ring('u0', { loop: 'ubb', th: 0, d: 18 }), ring('sL', { loop: 'ubb', th: 75, d: 12 }), ring('sR', { loop: 'ubb', th: -75, d: 12 }),
    ring('a1L', { s: 'T', th: 60, ref: 'yA', dy: 1, d: 10 }), ring('a1R', { s: 'T', th: -60, ref: 'yA', dy: 1, d: 10 }),
    ring('h0', { loop: 'hb', th: 0, d: 15 }), ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 2, d: 12 })],
  straps: [...pair('Kette Neckholder', 'c', 'r1', { chain: true }).map((q) => ({ ...q, b: 'r1' })), { name: 'Kettensäule', a: 'r1', b: 'r2', chain: true }, { name: 'Kettensäule', a: 'r2', b: 'r3', chain: true }, { name: 'Kettensäule', a: 'r3', b: 'u0', chain: true },
    ...pair('Kette Armausschnitt', 'a1', 's', { chain: true }), ...pair('Kettenbogen 1', 'r1', 'a1', { chain: true, sag: 1 }).map((q) => ({ ...q, a: 'r1' })),
    ...pair('Kettenbogen 2', 'r2', 's', { chain: true, sag: 3 }).map((q) => ({ ...q, a: 'r2', via: [{ s: 'T', th: (q.side === 'L' ? 1 : -1) * 62, ref: 'yB', dy: 4 }] })),
    ...pair('Kettenbogen 3', 'r3', 's', { chain: true, sag: 2 }).map((q) => ({ ...q, a: 'r3' })), { name: 'Kette Schritt', a: 'h0', b: 'cr', chain: true }],
};
T.halsbandKette = {
  name: 'Halsband-Kettengeschirr', hint: 'breites Halsband mit Ziernieten und Hängering, Kettenbögen zum Ledergurt unter der Brust',
  loops: [{ id: 'col', name: 'Halsband breit', s: 'T', ref: 'yN', dy: 1, w: 40, studs: 8 }, { id: 'ubb', name: 'Unterbrustgurt', s: 'T', ref: 'yUB', dy: -3, w: 25 }],
  nodes: [{ id: 'cF', type: 'dring', loop: 'col', th: 0, d: 30 }, ring('cL', { loop: 'col', th: 50, d: 15 }), ring('cR', { loop: 'col', th: -50, d: 15 }), ring('ckL', { loop: 'col', th: 120, d: 15 }), ring('ckR', { loop: 'col', th: -120, d: 15 }), buckle('cB', { loop: 'col', th: 180 }),
    ring('m', { s: 'T', th: 0, ref: 'yB', dy: 0, d: 25 }), ring('u0', { loop: 'ubb', th: 0, d: 20 }), ring('uL', { loop: 'ubb', th: 85, d: 20 }), ring('uR', { loop: 'ubb', th: -85, d: 20 }),
    ring('ubL', { loop: 'ubb', th: 140, d: 20 }), ring('ubR', { loop: 'ubb', th: -140, d: 20 }), buckle('uB', { loop: 'ubb', th: 180 })],
  straps: [...pair('Kette Hals–Mitte', 'c', 'm', { chain: true }).map((q) => ({ ...q, b: 'm' })), { name: 'Kette Mitte–Gurt', a: 'm', b: 'u0', chain: true },
    ...pair('Kette außen', 'c', 'u', { chain: true, via: (sd) => [{ s: 'T', th: sd * 72, ref: 'yA', dy: 0 }] }), ...pair('Kette Rücken', 'ck', 'ub', { chain: true }),
    ...pair('Hängekette', 'u', 'u0', { chain: true, sag: 9 }).map((q) => ({ ...q, b: 'u0' }))],
};
T.dreiring = {
  name: 'Dreiring-Neckholder', hint: 'Nackenträger, zwei große Brustringe mit Mittelring, Ringsteg zum breiten Taillengurt',
  loops: [{ id: 'nk', name: 'Nackenträger', s: 'T', ref: 'yN', dy: -1 }, { id: 'wb', name: 'Taillengurt breit', s: 'T', ref: 'yW', dy: 0, w: 50 }],
  nodes: [ring('nL', { loop: 'nk', th: 40 }), ring('nR', { loop: 'nk', th: -40 }), buckle('nB', { loop: 'nk', th: 180 }),
    ring('bL', { s: 'T', bx: 1, ref: 'yB', dy: 0, d: 90, wire: 6 }), ring('bR', { s: 'T', bx: -1, ref: 'yB', dy: 0, d: 90, wire: 6 }), ring('mc', { s: 'T', th: 0, ref: 'yB', dy: 0, d: 25 }),
    ring('lo', { s: 'T', th: 0, ref: 'yUB', dy: -2, d: 30 }), ring('wF', { loop: 'wb', th: 0, d: 25 }), ring('kL', { s: 'T', th: 150, ref: 'yUB', dy: 0 }), ring('kR', { s: 'T', th: -150, ref: 'yUB', dy: 0 }), buckle('wB', { loop: 'wb', th: 180 }), ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 2 })],
  straps: [...pair('Halsträger', 'n', 'b'), ...pair('Ringsteg', 'b', 'mc').map((q) => ({ ...q, b: 'mc' })), { name: 'Mittelsteg', a: 'mc', b: 'lo' }, { name: 'Bauchsteg', a: 'lo', b: 'wF' },
    ...pair('Ring–Rücken', 'b', 'k', { via: (sd) => [UA(sd, -8)] }), { name: 'Rückenband', a: 'kL', b: 'kR', via: [{ s: 'T', th: 180, ref: 'yUB', dy: 0 }] }, { name: 'Schrittriemen', a: 'wF', b: 'cr' }],
};
T.ringBH = {
  name: 'Ring-BH', hint: 'runde Leder-Cuprahmen, Mittelring und Seitenringe, Doppelband unter der Brust, Träger',
  loops: [{ id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: 1 }, { id: 'ub2', name: 'Unterbrustband unten', s: 'T', ref: 'yUB', dy: -2.5 }],
  nodes: [ring('c', { s: 'T', th: 0, ref: 'yB', dy: 0, d: 30 }), ring('oL', { s: 'T', bx: 1.72, ref: 'yB', dy: 0, d: 30 }), ring('oR', { s: 'T', bx: -1.72, ref: 'yB', dy: 0, d: 30 }),
    { id: 'tL', type: 'rivet', s: 'T', bx: 1, ref: 'yB', dy: 7 }, { id: 'tR', type: 'rivet', s: 'T', bx: -1, ref: 'yB', dy: 7 },
    ring('u0', { loop: 'ubb', th: 0 }), ring('sL', { loop: 'ubb', th: 85 }), ring('sR', { loop: 'ubb', th: -85 }),
    ring('kL', { loop: 'ubb', th: 150 }), ring('kR', { loop: 'ubb', th: -150 }), buckle('uB', { loop: 'ubb', th: 180 }), ring('v0', { loop: 'ub2', th: 0 }), buckle('vB', { loop: 'ub2', th: 180 })],
  straps: [...pair('Cuprahmen oben innen', 't', 'c', { via: (sd) => cupArc(sd, [130]) }).map((q) => ({ ...q, b: 'c' })), ...pair('Cuprahmen oben außen', 't', 'o', { via: (sd) => cupArc(sd, [50]) }),
    ...pair('Cuprahmen unten', 'o', 'c', { via: (sd) => cupArc(sd, [-35, -70, -110, -145]) }).map((q) => ({ ...q, b: 'c' })), ...pair('Cup Mitte', 'o', 'c').map((q) => ({ ...q, b: 'c' })),
    ...pair('Seitensteg', 'o', 's'), ...pair('Träger', 't', 'k', { via: (sd) => [SH(sd)] }), { name: 'Mittelsteg', a: 'c', b: 'u0' }, { name: 'Mittelsteg unten', a: 'u0', b: 'v0' }],
};
T.kettenSchleier = {
  name: 'Halsband mit Kettenschleier', hint: 'Halsband mit Ring, Lederstreben, Kettendreiecke und hängende Ketten am Unterbrustgurt',
  loops: [{ id: 'col', name: 'Halsband', s: 'T', ref: 'yN', dy: 1, w: 30, studs: 4 }, { id: 'ubb', name: 'Unterbrustgurt', s: 'T', ref: 'yUB', dy: -1, w: 25 }],
  nodes: [ring('cF', { loop: 'col', th: 0, d: 20 }), ring('cL', { loop: 'col', th: 60, d: 15 }), ring('cR', { loop: 'col', th: -60, d: 15 }), buckle('cB', { loop: 'col', th: 180 }),
    ring('m', { s: 'T', th: 0, ref: 'yB', dy: 5, d: 25 }), ring('sL', { s: 'T', th: 75, ref: 'yA', dy: -3, d: 15 }), ring('sR', { s: 'T', th: -75, ref: 'yA', dy: -3, d: 15 }),
    ring('u0', { loop: 'ubb', th: 0, d: 20 }), ring('uL', { loop: 'ubb', th: 45, d: 15 }), ring('uR', { loop: 'ubb', th: -45, d: 15 }), ring('u2L', { loop: 'ubb', th: 95, d: 15 }), ring('u2R', { loop: 'ubb', th: -95, d: 15 }), buckle('uB', { loop: 'ubb', th: 180 })],
  straps: [{ name: 'Lederstrebe', a: 'cF', b: 'm', w: 15 }, ...pair('Lederstrebe seitlich', 'c', 's', { w: 15 }),
    ...pair('Kette Mitte–Seite', 'm', 's', { chain: true, sag: 2 }).map((q) => ({ ...q, a: 'm' })), ...pair('Kette Seite–Gurt', 's', 'u2', { chain: true }), { name: 'Kette Mitte–Gurt', a: 'm', b: 'u0', chain: true },
    ...pair('Kettenschleier oben', 'u', 'u2', { chain: true, sag: 3 }), ...pair('Kettenschleier unten', 'u', 'u2', { chain: true, sag: 6 }), ...pair('Kettenschleier Mitte', 'u0', 'u', { chain: true, sag: 4 }).map((q) => ({ ...q, a: 'u0' }))],
};
T.leiterBody = {
  name: 'Leiter-Body', hint: 'Y-Träger, drei Quergurte mit Mittelringen, Mittelsteg durch den Schritt zum Rücken',
  loops: [{ id: 'q1', name: 'Quergurt Brust', s: 'T', ref: 'yB', dy: 3 }, { id: 'q2', name: 'Quergurt Unterbrust', s: 'T', ref: 'yUB', dy: -2 }, { id: 'q3', name: 'Quergurt Taille', s: 'T', ref: 'yW', dy: -3 }],
  nodes: [ring('y', { s: 'T', th: 0, ref: 'yA', dy: 3 }), ring('yk', { s: 'T', th: 180, ref: 'yA', dy: 0 }),
    ring('a1', { loop: 'q1', th: 0 }), buckle('b1', { loop: 'q1', th: 180 }), ring('a2', { loop: 'q2', th: 0 }), buckle('b2', { loop: 'q2', th: 180 }),
    ring('a3', { loop: 'q3', th: 0 }), ring('k3', { loop: 'q3', th: 180 }), buckle('b3', { loop: 'q3', th: 100 }), ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 2 })],
  straps: [{ name: 'Y-Träger', a: 'y', b: 'yk', via: [SH(1)], side: 'L' }, { name: 'Y-Träger', a: 'y', b: 'yk', via: [SH(-1)], side: 'R' },
    { name: 'Mittelsteg', a: 'y', b: 'a1' }, { name: 'Mittelsteg', a: 'a1', b: 'a2' }, { name: 'Mittelsteg', a: 'a2', b: 'a3' }, { name: 'Rückensteg', a: 'yk', b: 'k3' },
    { name: 'Schrittriemen vorn', a: 'a3', b: 'cr' }, { name: 'Schrittriemen hinten', a: 'cr', b: 'k3', via: [{ crotch: true, z: 1 }, { crotch: true, z: -4 }] }],
};
T.kettenNetz = {
  name: 'Ketten-Netz', hint: 'Kettenrock mit Ringknoten auf drei Ebenen, Bögen und Fransen an der Hüfte',
  loops: [{ id: 'col', name: 'Halskette', s: 'T', ref: 'yN', dy: 0, chain: true }, { id: 'ubb', name: 'Unterbrustkette', s: 'T', ref: 'yUB', dy: 0, chain: true }, { id: 'hb', name: 'Hüftkette', s: 'T', ref: 'yH', dy: 4, chain: true }],
  nodes: [ring('cL', { loop: 'col', th: 40, d: 12 }), ring('cR', { loop: 'col', th: -40, d: 12 }), ring('tL', { s: 'T', bx: 1.4, ref: 'yB', dy: 8, d: 15 }), ring('tR', { s: 'T', bx: -1.4, ref: 'yB', dy: 8, d: 15 }),
    ring('u0', { loop: 'ubb', th: 0, d: 20 }), ring('uL', { loop: 'ubb', th: 45, d: 15 }), ring('uR', { loop: 'ubb', th: -45, d: 15 }), ring('u2L', { loop: 'ubb', th: 100, d: 15 }), ring('u2R', { loop: 'ubb', th: -100, d: 15 }),
    ring('w0', { s: 'T', th: 0, ref: 'yW', dy: -2, d: 20 }), ring('wL', { s: 'T', th: 70, ref: 'yW', dy: -3, d: 15 }), ring('wR', { s: 'T', th: -70, ref: 'yW', dy: -3, d: 15 }),
    ring('h0', { loop: 'hb', th: 0, d: 15 }), ring('hL', { loop: 'hb', th: 35, d: 15 }), ring('hR', { loop: 'hb', th: -35, d: 15 }),
    { id: 'f1L', type: 'end', s: 'T', th: 10, ref: 'yC', dy: 0 }, { id: 'f1R', type: 'end', s: 'T', th: -10, ref: 'yC', dy: 0 }, { id: 'f2L', type: 'end', s: 'T', th: 30, ref: 'yC', dy: 2 }, { id: 'f2R', type: 'end', s: 'T', th: -30, ref: 'yC', dy: 2 }],
  straps: [...pair('Kette Hals–Brust', 'c', 't', { chain: true }), ...pair('Kette Cup', 't', 'u', { chain: true, sag: 1.5 }), ...pair('Kette Cup innen', 't', 'u0', { chain: true, sag: 1.5 }).map((q) => ({ ...q, b: 'u0' })),
    { name: 'Kette Mitte', a: 'u0', b: 'w0', chain: true }, ...pair('Kette Diagonale', 'u', 'w', { chain: true }), ...pair('Kettenbogen Taille', 'w', 'w0', { chain: true, sag: 4 }).map((q) => ({ ...q, b: 'w0' })), ...pair('Kette Flanke', 'u2', 'w', { chain: true }),
    { name: 'Kette Mitte unten', a: 'w0', b: 'h0', chain: true }, ...pair('Kette Diagonale unten', 'w', 'h', { chain: true }),
    ...pair('Franse', 'h0', 'f1', { chain: true }).map((q) => ({ ...q, a: 'h0' })), ...pair('Franse', 'h', 'f2', { chain: true })],
};
T.hueftSchenkel = {
  name: 'Hüftgeschirr mit Schenkelbändern', hint: 'Hüftgurt mit Rückenring, Riemen vorn und hinten zu den Schenkelbändern, D-Ringe für Fesseln',
  loops: [{ id: 'hb', name: 'Hüftgurt', s: 'T', ref: 'yH', dy: 7, w: 25 }, ...loopLR('lg', 'Schenkelband', 'yC', -12).map((l) => ({ ...l, w: 25 }))],
  nodes: [ring('hK', { loop: 'hb', th: 180, d: 30 }), ring('hFL', { loop: 'hb', th: 30 }), ring('hFR', { loop: 'hb', th: -30 }), { id: 'dL', type: 'dring', loop: 'hb', th: 95, d: 30 }, { id: 'dR', type: 'dring', loop: 'hb', th: -95, d: 30 },
    ring('hBL', { loop: 'hb', th: 150 }), ring('hBR', { loop: 'hb', th: -150 }), buckle('hS', { loop: 'hb', th: 0 }),
    ring('gfL', { loop: 'lgL', th: 20 }), ring('gfR', { loop: 'lgR', th: -20 }), ring('gkL', { loop: 'lgL', th: 160 }), ring('gkR', { loop: 'lgR', th: -160 }), buckle('gsL', { loop: 'lgL', th: 90 }), buckle('gsR', { loop: 'lgR', th: -90 })],
  straps: [...pair('Schenkelriemen vorn', 'hF', 'gf'), ...pair('Schenkelriemen hinten', 'hB', 'gk')],
};
T.taillengurt = {
  name: 'Breiter Taillengurt', hint: 'Taillengurt 60 mm mit D-Ringen und Frontring, schmaler Gurt darüber',
  loops: [{ id: 'wb', name: 'Taillengurt breit', s: 'T', ref: 'yW', dy: 0, w: 60, studs: 10 }, { id: 'w2', name: 'Aufgesetzter Gurt', s: 'T', ref: 'yW', dy: 0, w: 20 }],
  nodes: [ring('wF', { loop: 'wb', th: 0, d: 40, wire: 6 }), { id: 'dL', type: 'dring', loop: 'wb', th: 70, d: 40 }, { id: 'dR', type: 'dring', loop: 'wb', th: -70, d: 40 }, { id: 'dkL', type: 'dring', loop: 'wb', th: 140, d: 40 }, { id: 'dkR', type: 'dring', loop: 'wb', th: -140, d: 40 },
    { id: 'eL', type: 'rivet', loop: 'w2', th: 115 }, { id: 'eR', type: 'rivet', loop: 'w2', th: -115 }, buckle('wB1', { loop: 'w2', th: 160 }), buckle('wB2', { loop: 'w2', th: -160 })],
  straps: [],
};
T.doppelTraeger = {
  name: 'Doppelgurt mit H-Rücken', hint: 'Schulterträger als H auf dem Rücken, vorn zu zwei Gurten unter der Brust',
  loops: [{ id: 'g1', name: 'Brustgurt oben', s: 'T', ref: 'yUB', dy: 1 }, { id: 'g2', name: 'Brustgurt unten', s: 'T', ref: 'yUB', dy: -3 }],
  nodes: [ring('f1L', { loop: 'g1', th: 30 }), ring('f1R', { loop: 'g1', th: -30 }), ring('k1L', { loop: 'g1', th: 160 }), ring('k1R', { loop: 'g1', th: -160 }), buckle('b1', { loop: 'g1', th: 0 }),
    ring('f2L', { loop: 'g2', th: 30 }), ring('f2R', { loop: 'g2', th: -30 }), ring('k2L', { loop: 'g2', th: 160 }), ring('k2R', { loop: 'g2', th: -160 }), buckle('b2', { loop: 'g2', th: 0 }),
    ring('hL', { s: 'T', th: 165, ref: 'yA', dy: 3 }), ring('hR', { s: 'T', th: -165, ref: 'yA', dy: 3 })],
  straps: [...pair('Schulterträger', 'f1', 'h', { via: (sd) => [SH(sd)] }), ...pair('Rückenträger', 'h', 'k1'), { name: 'H-Quersteg', a: 'hL', b: 'hR' }, ...pair('Steg vorn', 'f1', 'f2'), ...pair('Steg hinten', 'k1', 'k2')],
};
T.kreuzGanz = {
  name: 'Kreuz-Ganzkörper', hint: 'Neckholder zum Brustring, Cuprahmen, Taillengurt, Diagonalen zu den Schenkelbändern',
  loops: [COLLAR, { id: 'ubb', name: 'Unterbrustband', s: 'T', ref: 'yUB', dy: -1 }, { id: 'wb', name: 'Taillengurt', s: 'T', ref: 'yW', dy: -2 }, ...loopLR('lg', 'Schenkelband', 'yC', -10), ...loopLR('lg2', 'Schenkelband unten', 'yC', -15)],
  nodes: [ring('cF', { loop: 'col', th: 0 }), buckle('cB', { loop: 'col', th: 180 }), ring('m', { s: 'T', th: 0, ref: 'yB', dy: 5, d: 30 }),
    ring('uL', { loop: 'ubb', th: 70 }), ring('uR', { loop: 'ubb', th: -70 }), ring('u0', { loop: 'ubb', th: 0 }), buckle('uB', { loop: 'ubb', th: 180 }),
    ring('w0', { loop: 'wb', th: 0 }), ring('wL', { loop: 'wb', th: 60 }), ring('wR', { loop: 'wb', th: -60 }), buckle('wB', { loop: 'wb', th: 180 }), ring('cr', { s: 'T', th: 0, ref: 'yC', dy: 3 }),
    ring('gL', { loop: 'lgL', th: 30 }), ring('gR', { loop: 'lgR', th: -30 }), ring('g2L', { loop: 'lg2L', th: 30 }), ring('g2R', { loop: 'lg2R', th: -30 }), buckle('gbL', { loop: 'lgL', th: 120 }), buckle('gbR', { loop: 'lgR', th: -120 }), buckle('g2bL', { loop: 'lg2L', th: 120 }), buckle('g2bR', { loop: 'lg2R', th: -120 })],
  straps: [{ name: 'Halssteg', a: 'cF', b: 'm' }, ...pair('Cuprahmen', 'm', 'u', { via: (sd) => cupArc(sd, [150, 125, 100, 75, 50, 25, 0, -20], 8, 7, 8) }).map((q) => ({ ...q, a: 'm' })), { name: 'Mittelsteg', a: 'm', b: 'u0' }, { name: 'Bauchsteg', a: 'u0', b: 'w0' },
    { name: 'Diagonale', a: 'wL', b: 'cr', side: 'L' }, { name: 'Diagonale', a: 'wR', b: 'cr', side: 'R' }, ...pair('Schenkelsteg', 'w', 'g'), ...pair('Schenkelsteg unten', 'g', 'g2')],
};
const CATS = { grund: 'Grundformen', brust: 'Brust und Oberkörper', body: 'Body und Ganzkörper', kette: 'Ketten', guertel: 'Gurte und Hüfte' };
const CAT = { bra: 'grund', cross: 'grund', body: 'grund', full: 'grund', halsKreuz: 'brust', rueckenX: 'brust', yGurt: 'brust', kaefig: 'brust', dreiring: 'brust', ringBH: 'brust', doppelTraeger: 'brust', halsbandKette: 'kette', kettenSchleier: 'kette', kettenY: 'kette', kettenSchmuck: 'kette', kettenBody: 'kette', kettenBikini: 'kette', kettenLeiter: 'kette', kettenNetz: 'kette', herzring: 'body', schleife: 'body', oring: 'body', oringDreieck: 'body', offen: 'body', doppelsteg: 'body', strapsStern: 'body', riemenBikini: 'body', leiterBody: 'body', kreuzGanz: 'body', hueftSchenkel: 'guertel', taillengurt: 'guertel' };
for (const k in T) { T[k].cat = CAT[k] || 'body'; delete T[k].group; }
const TEMPLATES = T;

const DEFAULT_SET = { width: 20, thick: 3, ringD: 25, wire: 4, fold: 3, buckleLen: 3, holes: 5, holeGap: 2, tip: 4, ease: 1.5, fit: 0, rivets: 2, waste: 10, mat: 'glatt', color: 'schwarz', metal: 'chrom', chainType: 'anker' };

// ---------- Materialien ----------
// stretch: Dehnung im Tragen in % (Riemen wird um len*stretch/(100+stretch) kürzer zugeschnitten)
const MATERIALS = {
  glatt: { name: 'Blankleder (Rind, pflanzlich gegerbt)', thick: 3, stretch: 0, rough: 0.5, clear: 0, stitch: true, color: 'schwarz', note: 'formstabil, ideal für tragende Riemen; Kanten schleifen und polieren' },
  sattel: { name: 'Sattlerleder (kräftig)', thick: 4, stretch: 0, rough: 0.55, clear: 0, stitch: true, color: 'cognac', note: 'sehr steif, für breite Gurte und Halsbänder; vor dem Umschlagen anfeuchten' },
  nappa: { name: 'Nappa (weich, chromgegerbt)', thick: 1.6, stretch: 2, rough: 0.62, clear: 0, stitch: true, color: 'schwarz', note: 'weich auf der Haut, dehnt sich etwas: wird 2 % kürzer zugeschnitten; doppelt legen oder füttern' },
  lack: { name: 'Lackleder', thick: 1.4, stretch: 1, rough: 0.12, clear: 1, stitch: true, color: 'schwarz', note: 'Hochglanz, knickempfindlich: Umschläge nicht scharf falzen' },
  wetlook: { name: 'Wetlook / Kunstleder', thick: 1.2, stretch: 3, rough: 0.2, clear: 0.6, stitch: true, color: 'schwarz', note: 'günstig, leicht dehnbar: 3 % kürzer; Umschläge nähen statt nieten' },
  biothane: { name: 'Biothane (beschichtetes Gurtband)', thick: 2.5, stretch: 0, rough: 0.35, clear: 0.2, stitch: false, color: 'schwarz', note: 'wasserfest, Kanten fransen nicht, mit Hohlnieten oder Chicago-Schrauben verbinden' },
  elastik: { name: 'Elastikband (gewebt)', thick: 1, stretch: 12, rough: 0.8, clear: 0, stitch: false, weave: true, color: 'rot', note: 'sitzt unter Spannung: 12 % kürzer zugeschnitten; Enden umnähen, Ringe einschlaufen' },
};
const COLORS = { schwarz: 0x141213, braun: 0x4a2c1a, cognac: 0x8a4b22, natur: 0xc49a6c, rot: 0x9c1a1f, bordeaux: 0x4f1320, weiss: 0xe9e6df, rosa: 0xd58ca0 };
const METALS = {
  chrom: { name: 'Chrom glänzend', color: 0xd4d7de, rough: 0.16 },
  stahl: { name: 'Edelstahl gebürstet', color: 0xb8bcc4, rough: 0.38 },
  schwarz: { name: 'Schwarz matt', color: 0x2a2a2e, rough: 0.55 },
  gunmetal: { name: 'Gunmetal', color: 0x4c4e56, rough: 0.3 },
  messing: { name: 'Messing', color: 0xc8a052, rough: 0.28 },
  gold: { name: 'Gold', color: 0xe2b85a, rough: 0.18 },
  rose: { name: 'Roségold', color: 0xd99c86, rough: 0.2 },
};
// Kettentypen: Glied außen (mm), Drahtstärke (mm), Gewicht (g/m, Richtwert Stahl), flach = Panzerkette
const CHAINS = {
  fein: { name: 'Ankerkette fein', L: 7, W: 5, wire: 1.2, gpm: 25 },
  anker: { name: 'Ankerkette mittel', L: 11, W: 7.5, wire: 1.8, gpm: 60 },
  massiv: { name: 'Ankerkette massiv', L: 17, W: 11.5, wire: 3, gpm: 170 },
  panzer: { name: 'Panzerkette', L: 9, W: 7, wire: 1.8, gpm: 75, flat: true },
};

function levelY(body, ref, dy) {
  const L = body.L;
  const y = ref === 'ySh' ? (L.ySh != null ? L.ySh : L.yS + (L.yN - L.yS) * 0.72) : L[ref];
  return y + (dy || 0);
}
function thetaForX(body, x, y) { // vorderer Winkel mit Oberflächen-x = x
  const S = body.surfs.T; let th = 0;
  for (let i = 0; i < 30; i++) { const r = S.r(th, y), c = S.c(y); th = Math.asin(clamp((x - c[0]) / r, -0.99, 0.99)); }
  return th;
}

const RINGS = ['ring', 'dring', 'heart'];
// Ganzer Rechengang: liefert Geometrie + Zuschnitt
function solve(body, tpl, set, over) {
  set = { ...DEFAULT_SET, ...set }; over = over || {};
  const MAT = MATERIALS[set.mat] || MATERIALS.glatt;
  const off = set.thick / 20; // Mittellinie des Leders über der Haut (mm -> cm, halbe Dicke)
  const loops = {}, nodes = {};
  for (const l of tpl.loops) {
    const o = over[l.id] || {};
    const y = levelY(body, l.ref, l.dy + (o.dy || 0));
    loops[l.id] = { ...l, y, H: loopHull(body, l.s, y, off) };
  }
  for (const n of tpl.nodes) {
    const o = over[n.id] || {};
    let s, th, y;
    if (n.loop) { const l = loops[n.loop]; s = l.s; y = l.y; th = (o.th != null ? o.th : n.th) * DEG; }
    else {
      s = n.s; y = levelY(body, n.ref, n.dy + (o.dy || 0));
      th = o.th != null ? o.th * DEG : n.bx ? thetaForX(body, n.bx * body.m.bpDist / 2, y) : n.th * DEG;
    }
    const p = n.loop ? loops[n.loop].H.at(th).p : surfPoint(body, s, th, y, off);
    const d = n.d || set.ringD;
    nodes[n.id] = { ...n, s, th, y, p, d, wire: n.wire || set.wire, R: RINGS.includes(n.type) ? (d / 2 + (n.wire || set.wire) / 2) / 10 : 0, nrm: surfNormal(body, s, th, y) };
  }
  const pieces = [], drawn = [];
  // Zugaben je Ende: minus = Teil des Laufwegs im Beschlag, plus = Umschlag/Zunge/Überlappung
  const endAllow = (N, role, chain, w) => {
    const t = N.type;
    if (chain) return t === 'end' ? { minus: 0, plus: 0, rivet: 0, label: 'freies Ende' } : { minus: N.R || 0, plus: 0, rivet: 0, label: 'Karabiner' };
    if (RINGS.includes(t)) return { minus: N.R, plus: set.fold, rivet: set.rivets, label: t === 'dring' ? 'D-Ring' : t === 'heart' ? 'Herzring' : 'Ring' };
    if (t === 'rivet') return { minus: 0, plus: w / 10, rivet: 1, label: 'Nietkreuz' };
    if (t === 'clip') return { minus: 0.6, plus: set.fold, rivet: set.rivets, label: 'Strapshalter' };
    if (t === 'end') return { minus: 0, plus: 1, rivet: 0, label: 'Spitze' };
    if (role === 'tongue') return { minus: 0, plus: (set.holes - 1) / 2 * set.holeGap + set.tip, rivet: 0, label: 'Zunge' };
    return { minus: set.buckleLen / 2, plus: set.fold, rivet: set.rivets, label: 'Schnalle' };
  };
  const stretchOf = (len, chain) => chain ? 0 : -len * MAT.stretch / (100 + MAT.stretch);
  const addPiece = (o) => {
    const { name, side, pts, len, eA, eB, ease, key, chain, width, studs, A, B, rA, rB, loop } = o;
    const minus = eA.minus + eB.minus, plus = eA.plus + eB.plus;
    const cut = len - minus + plus + ease;
    pieces.push({ key, name, side, path: len, minus, plus, ease, cut, rivets: eA.rivet + eB.rivet, ends: eA.label + ' / ' + eB.label, chain: !!chain, width: chain ? 0 : width, studs: studs || 0 });
    drawn.push({ key, pts, chain: !!chain, w: width, studs: studs || 0, a: A.id, b: B.id, roleA: rA, roleB: rB, loop });
  };
  // Verbindungsriemen
  tpl.straps.forEach((st, i) => {
    const A = nodes[st.a], B = nodes[st.b];
    const via = (st.via || []).map((v) => { if (v.crotch) { const T = body.surfs.T, y = T.ymin, c = T.c(y); return { s: 'X', th: 0, y, p: [c[0], y - off - 0.3, c[1] + v.z] }; } const y = levelY(body, v.ref, v.dy); const th = v.bx ? thetaForX(body, v.bx * body.m.bpDist / 2, y) : v.th * DEG; return { s: v.s, th, y, p: surfPoint(body, v.s, th, y, off) }; });
    let tp = tautPath(body, [A, ...via, B], off);
    if (st.sag) tp = sagPath(body, tp.pts, st.sag, off);
    const width = st.w || set.width;
    const ease = st.chain ? 0 : tp.len * set.fit / 100 + stretchOf(tp.len, false);
    addPiece({ name: st.name, side: st.side, pts: tp.pts, len: tp.len, eA: endAllow(A, 'frame', st.chain, width), eB: endAllow(B, 'frame', st.chain, width), ease, key: st.id || 's' + i, chain: st.chain, width, studs: st.studs, A, B, rA: 'frame', rB: 'frame' });
  });
  // Schlaufen, durch Knoten in Stücke geteilt
  for (const l of tpl.loops) {
    if (l.ghost) continue; // nur Träger für Knoten (z. B. Strumpfrand)
    const L = loops[l.id];
    const ns = tpl.nodes.filter((n) => n.loop === l.id).map((n) => nodes[n.id]).sort((a, b) => ((a.th + 2 * Math.PI) % (2 * Math.PI)) - ((b.th + 2 * Math.PI) % (2 * Math.PI)));
    const k = ns.length, width = l.w || set.width;
    for (let i = 0; i < k; i++) {
      const A = ns[i], B = ns[(i + 1) % k];
      const la = L.H.at(A.th).len, lb = L.H.at(B.th).len;
      let len = (lb - la + L.H.total) % L.H.total; if (k === 1) len = L.H.total;
      let a0 = A.th, a1 = B.th; while (a1 <= a0) a1 += 2 * Math.PI; if (k === 1) a1 = a0 + 2 * Math.PI;
      const pts = []; const nseg = Math.max(8, Math.ceil(len / 1.2)); for (let j = 0; j <= nseg; j++) pts.push(L.H.at(lerp(a0, a1, j / nseg)).p);
      const ease = l.chain ? 0 : set.ease * len / L.H.total + stretchOf(len, false);
      const flip = l.side === 'R';
      const rA = A.type === 'buckle' && !flip ? 'tongue' : 'frame', rB = B.type === 'buckle' && flip ? 'tongue' : 'frame';
      const part = k > 1 ? (A.type === 'buckle' || B.type === 'buckle' ? ' (Schnallenteil)' : ' (Teilstück)') : '';
      const studs = l.studs ? Math.round(l.studs * len / L.H.total) : 0;
      addPiece({ name: l.name + part, side: l.side, pts, len, eA: endAllow(A, rA, l.chain, width), eB: endAllow(B, rB, l.chain, width), ease, key: l.id + ':' + i, chain: l.chain, width, studs, A, B, rA, rB, loop: l.id });
    }
  }
  // breite Gurte: Umfang an Ober- und Unterkante (Konturschnitt)
  const contour = tpl.loops.filter((l) => !l.ghost && !l.chain && (l.w || set.width) >= 30).map((l) => {
    const L = loops[l.id], h = (l.w || set.width) / 20;
    return { name: l.name, top: loopHull(body, l.s, L.y + h, off).total, mid: L.H.total, bot: loopHull(body, l.s, L.y - h, off).total, w: l.w || set.width };
  });
  const nodeList = Object.values(nodes);
  const cnt = (f) => nodeList.filter(f).length;
  const ringSizes = {};
  for (const n of nodeList) if (RINGS.includes(n.type)) { const k = n.type + ':' + n.d; ringSizes[k] = (ringSizes[k] || 0) + 1; }
  const rings = cnt((n) => RINGS.includes(n.type)), buckles = cnt((n) => n.type === 'buckle');
  const rivets = pieces.reduce((s, p) => s + p.rivets, 0);
  const leather = pieces.filter((p) => !p.chain);
  const total = leather.reduce((s, p) => s + p.cut, 0);
  const byWidth = {}; for (const p of leather) byWidth[p.width] = (byWidth[p.width] || 0) + p.cut;
  const chain = pieces.reduce((s, p) => s + (p.chain ? p.cut : 0), 0);
  const carabiners = pieces.filter((p) => p.chain).reduce((s, p) => s + (p.ends.split(' / ').filter((x) => x === 'Karabiner').length), 0);
  const CH = CHAINS[set.chainType] || CHAINS.anker;
  return {
    pieces, drawn, nodes: nodeList, loops, rings, buckles, rivets, keepers: buckles, total, chain, carabiners, set,
    totalWaste: total * (1 + set.waste / 100), byWidth, area: leather.reduce((s, p) => s + p.cut * p.width / 10, 0),
    ringSizes, clips: cnt((n) => n.type === 'clip'), rivetNodes: cnt((n) => n.type === 'rivet'), studs: pieces.reduce((s, p) => s + p.studs, 0),
    chainGram: chain / 100 * CH.gpm, material: MAT, contour,
  };
}
// Hängende Kette: Mitte sinkt um sag cm (Parabel als Näherung der Kettenlinie), bleibt außerhalb des Körpers
function sagPath(body, pts, sag, off) {
  const n = pts.length;
  const P = pts.map((p, i) => { const t = i / (n - 1), d = sag * 4 * t * (1 - t); return project(body, [p[0], p[1] - d, p[2]], off); });
  let len = 0; for (let i = 1; i < P.length; i++) len += v3.len(v3.sub(P[i], P[i - 1]));
  return { pts: P, len };
}

// Gleiche linke/rechte Teile zusammenfassen
function groupPieces(pieces) {
  const out = [];
  for (const p of pieces) {
    const g = out.find((q) => q.name === p.name && !!q.chain === !!p.chain && q.width === p.width && Math.abs(q.cut - p.cut) < 0.3);
    if (g) { g.qty++; g.keys.push(p.key); } else out.push({ ...p, qty: 1, keys: [p.key] });
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { CATS, hull, perim, clamp, lerp, buildBody, solve, TEMPLATES, PRESETS, MEASURES, DEFAULT_SET, groupPieces, surfPoint, surfNormal, MATERIALS, COLORS, METALS, CHAINS, v3 };
