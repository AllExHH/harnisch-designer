// SPDX-License-Identifier: GPL-3.0-or-later
// Realistischer Körper: MakeHuman-Grundmesh (CC0) + Formziele, die wie BodySlide-Slider
// so eingestellt werden, dass das Modell die eingegebenen Schneidermaße trifft.
// Benötigt core.js (hull, perim, clamp, lerp).

const MeshBody = (() => {
  const unb64 = (s, T) => { const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };

  // Formziele, die der Löser verstellen darf (Gewicht -1 … +1) und welches Maß sie vor allem treiben
  const VARS = ['neck', 'shoulder', 'bust', 'underbust', 'waist', 'hip', 'thigh', 'backLen', 'hipDepth', 'bpDist', 'bpHeight', 'cup'];
  const FIT = [ // Maß, Gewichtung im Ausgleich
    ['neck', 1], ['shoulder', 1], ['bust', 1.5], ['underbust', 1.5], ['waist', 1.5], ['hip', 1.5], ['thigh', 1],
    ['backLen', 1], ['frontLen', 0.6], ['bpDist', 0.8], ['bpHeight', 0.8], ['hipDepth', 0.8],
  ];

  function load(data) {
    const n = data.nVerts;
    const base = unb64(data.pos, Float32Array);
    const tri = unb64(data.tri, Uint16Array);
    const sp = (t) => ({ i: unb64(t.i, Uint16Array), d: unb64(t.d, Int16Array) });
    const T = {};
    for (const [k, t] of Object.entries(data.targets)) T[k] = t.i ? sp(t) : { decr: sp(t.decr), incr: sp(t.incr) };
    const bodyIdx = Uint32Array.from(new Set(tri));
    return { n, base, tri, T, joints: data.joints, lm: data.landmarks, bodyIdx };
  }

  // --- Mesh verformen ---
  function morph(D, w) {
    const P = Float32Array.from(D.base);
    const add = (t, s) => { if (!s) return; const { i, d } = t; for (let k = 0; k < i.length; k++) { const o = i[k] * 3; P[o] += s * d[k * 3] / 100; P[o + 1] += s * d[k * 3 + 1] / 100; P[o + 2] += s * d[k * 3 + 2] / 100; } };
    add(D.T.female, w.female || 0); add(D.T.male, w.male || 0);
    for (const k of VARS) {
      const v = w[k] || 0; if (!v) continue;
      if (k === 'cup') add(v > 0 ? D.T.cupMax : D.T.cupMin, Math.abs(v));
      else add(v > 0 ? D.T[k].incr : D.T[k].decr, Math.abs(v));
    }
    return P;
  }
  const pt = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const joint = (D, P, name) => { const ids = D.joints[name]; const s = [0, 0, 0]; for (const i of ids) for (let c = 0; c < 3; c++) s[c] += P[i * 3 + c] / ids.length; return s; };

  // --- Schnitt mit einer Ebene: geschlossene Konturen als 2D-Polygone ---
  // plane: {n:[..], d, u:[..], v:[..]}  (Punkt p liegt auf der Ebene, wenn n·p = d; u,v = 2D-Achsen)
  function slice(D, P, plane, ylo, yhi) {
    const { n: N, d } = plane, tri = D.tri;
    const segs = [];
    const s = (i) => N[0] * P[i * 3] + N[1] * P[i * 3 + 1] + N[2] * P[i * 3 + 2] - d;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      if (ylo != null) { const y0 = P[a * 3 + 1], y1 = P[b * 3 + 1], y2 = P[c * 3 + 1]; if (Math.max(y0, y1, y2) < ylo || Math.min(y0, y1, y2) > yhi) continue; }
      const sa = s(a), sb = s(b), sc = s(c);
      const cut = [];
      const ed = (i, j, si, sj) => { if ((si < 0) !== (sj < 0)) { const f = si / (si - sj); cut.push({ k: i < j ? i * 65536 + j : j * 65536 + i, p: [P[i * 3] + f * (P[j * 3] - P[i * 3]), P[i * 3 + 1] + f * (P[j * 3 + 1] - P[i * 3 + 1]), P[i * 3 + 2] + f * (P[j * 3 + 2] - P[i * 3 + 2])] }); } };
      ed(a, b, sa, sb); ed(b, c, sb, sc); ed(c, a, sc, sa);
      if (cut.length === 2) segs.push(cut);
    }
    // zu Konturen verketten
    const adj = new Map();
    const pts = new Map();
    for (const [A, B] of segs) {
      pts.set(A.k, A.p); pts.set(B.k, B.p);
      (adj.get(A.k) || adj.set(A.k, []).get(A.k)).push(B.k);
      (adj.get(B.k) || adj.set(B.k, []).get(B.k)).push(A.k);
    }
    const seen = new Set(), loops = [];
    const U = plane.u, V = plane.v;
    for (const k0 of adj.keys()) {
      if (seen.has(k0)) continue;
      const loop = []; let prev = null, cur = k0;
      while (cur != null && !seen.has(cur)) {
        seen.add(cur); const p = pts.get(cur);
        loop.push([U[0] * p[0] + U[1] * p[1] + U[2] * p[2], V[0] * p[0] + V[1] * p[1] + V[2] * p[2]]);
        const nx = adj.get(cur).find((q) => q !== prev && !seen.has(q)); prev = cur; cur = nx;
      }
      if (loop.length > 5) loops.push(loop);
    }
    return loops;
  }
  const hplane = (y) => ({ n: [0, 1, 0], d: y, u: [1, 0, 0], v: [0, 0, 1] });
  const inside = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const loopAround = (loops, x, z) => loops.find((l) => inside(l, x, z)) || null;
  const hullLen = (l) => (l ? perim(hull(l)) : 0);

  // Mittelprofil (vorne/hinten) aus Punkten nahe x = 0
  function midProfile(D, P, y0, y1, front, zc) {
    const bins = new Map();
    for (const i of D.bodyIdx) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      if (Math.abs(x) > 0.8 || y < y0 || y > y1 || (front ? z < zc : z > zc)) continue;
      const b = Math.round(y * 2), v = front ? z : -z;
      if (!bins.has(b) || v > bins.get(b)[1]) bins.set(b, [y, v]);
    }
    const p = [...bins.values()].sort((a, b) => a[0] - b[0]);
    if (p.length < 2) return 0;
    if (typeof DEBUG_PROFILE !== 'undefined') console.log(front ? 'front' : 'back', p.map((q) => q[0].toFixed(0) + ':' + q[1].toFixed(1)).join(' '));
    // obere konvexe Hülle (Maßband überbrückt Mulden)
    const h = [];
    for (const q of p) { while (h.length >= 2) { const a = h[h.length - 2], b = h[h.length - 1]; if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0) h.pop(); else break; } h.push(q); }
    let s = 0; for (let k = 1; k < h.length; k++) s += Math.hypot(h[k][0] - h[k - 1][0], h[k][1] - h[k - 1][1]);
    return s;
  }

  // Alle Maße am (skalierten) Mesh
  function measure(D, P) {
    const lm = D.lm, L = {};
    let ymin = Infinity, ymax = -Infinity;
    for (const i of D.bodyIdx) { const y = P[i * 3 + 1]; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
    const nipL = pt(P, lm.nippleL), nipR = pt(P, lm.nippleR), fold = pt(P, lm.foldL), jug = pt(P, lm.jugular), c7 = pt(P, lm.c7), crotch = pt(P, lm.crotch);
    const aL = pt(P, lm.acromionL), aR = pt(P, lm.acromionR);
    const pelvis = joint(D, P, 'pelvis'), legL = joint(D, P, 'l-upper-leg');
    const zc = (nipL[2] + c7[2]) / 2 - 2;
    const circ = (y) => hullLen(loopAround(slice(D, P, hplane(y), y - 1, y + 1), 0, zc));
    const M = { height: ymax - ymin };
    L.yB = (nipL[1] + nipR[1]) / 2; M.bust = circ(L.yB);
    L.yUB = fold[1]; M.underbust = circ(L.yUB);
    // Taille: schmalste Stelle zwischen Brustfalte und Becken
    let best = [Infinity, 0];
    for (let y = pelvis[1] + 2; y <= L.yUB - 3; y += 1) { const c = circ(y); if (c > 0 && c < best[0]) best = [c, y]; }
    for (let y = best[1] - 0.8; y <= best[1] + 0.8; y += 0.4) { const c = circ(y); if (c > 0 && c < best[0]) best = [c, y]; }
    M.waist = best[0]; L.yW = best[1];
    // Hüfte: stärkste Stelle zwischen Schritt und Taille
    best = [0, 0];
    for (let y = crotch[1] + 1.5; y <= L.yW - 6; y += 1) { const c = circ(y); if (c > best[0]) best = [c, y]; }
    M.hip = best[0]; L.yH = best[1];
    // Hals: schräge Ebene durch Halsgrube und 7. Halswirbel
    const tilt = clamp(Math.atan2(c7[1] - jug[1], jug[2] - c7[2]), 0, 35 * Math.PI / 180);
    const dv = [0, Math.sin(tilt), -Math.cos(tilt)], dl = 1;
    const vax = [0, dv[1] / dl, dv[2] / dl], nrm = [0, vax[2], -vax[1]];
    M.neck = Infinity;
    for (let up = 1; up <= 5; up += 1) {
      const j2 = [0, jug[1] + up, jug[2]];
      const nplane = { n: nrm, d: nrm[1] * j2[1] + nrm[2] * j2[2], u: [1, 0, 0], v: vax };
      const mid = [0, (j2[1] + c7[1] + up) / 2, (j2[2] + c7[2]) / 2];
      const c = hullLen(loopAround(slice(D, P, nplane, j2[1] - 4, c7[1] + up + 4), 0, vax[1] * mid[1] + vax[2] * mid[2]));
      if (c > 0 && c < M.neck) M.neck = c;
    }
    if (!isFinite(M.neck)) M.neck = 0;
    // Oberschenkel direkt unter dem Schritt
    const yT = crotch[1] - 2.5;
    M.thigh = hullLen(loopAround(slice(D, P, hplane(yT), yT - 1, yT + 1), legL[0] * 0.6 + 0.4 * (legL[0] > 0 ? 8 : -8), legL[2]));
    // Schulterbreite über den Rücken: Maßband-Hülle auf Schulterhöhe, hinterer Bogen zwischen den Schulterpunkten
    {
      const ys = (aL[1] + aR[1]) / 2;
      const loop = loopAround(slice(D, P, hplane(ys - 0.3), ys - 1.5, ys + 1), 0, zc);
      if (loop) {
        const h = hull(loop.concat([[aL[0], aL[2]], [aR[0], aR[2]]]));
        const near = (x, z) => { let b = 0, bd = Infinity; h.forEach((q, i) => { const d = (q[0] - x) ** 2 + (q[1] - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
        const i0 = near(aL[0], aL[2]), i1 = near(aR[0], aR[2]);
        const arc = (a, b) => { let s = 0, zs = 0, n = 0; for (let i = a; i !== b; i = (i + 1) % h.length) { const q = h[i], r = h[(i + 1) % h.length]; s += Math.hypot(q[0] - r[0], q[1] - r[1]); zs += q[1]; n++; } return [s, zs / Math.max(1, n)]; };
        const A = arc(i0, i1), B = arc(i1, i0);
        M.shoulder = A[1] < B[1] ? A[0] : B[0];
      } else M.shoulder = Math.hypot(aL[0] - aR[0], aL[2] - aR[2]);
    }
    M.backLen = midProfile(D, P, L.yW, c7[1], false, zc);
    M.frontLen = midProfile(D, P, L.yW, jug[1], true, zc);
    M.bpDist = Math.hypot(nipL[0] - nipR[0], nipL[2] - nipR[2]);
    M.bpHeight = jug[1] - L.yB;
    M.hipDepth = L.yW - L.yH;
    Object.assign(L, { jug, c7, crotch, aL, aR, nipL, zc, ymin, ymax });
    return { M, L };
  }

  function scaled(D, w, height) {
    let P = morph(D, w);
    let ymin = Infinity, ymax = -Infinity;
    for (const i of D.bodyIdx) { const y = P[i * 3 + 1]; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
    const s = height / (ymax - ymin);
    for (let k = 0; k < P.length; k++) P[k] *= s;
    return P;
  }

  // Gauß-Newton mit Dämpfung und Grenzen: Formziel-Gewichte so wählen, dass die Maße passen
  function fit(D, m, sex) {
    const w = { female: sex === 'mann' ? 0 : 1, male: sex === 'mann' ? 1 : 0 };
    for (const k of VARS) w[k] = 0;
    const evalM = (ww) => measure(D, scaled(D, ww, m.height)).M;
    const resid = (M) => FIT.map(([k, g]) => (m[k] - M[k]) * g);
    let M = evalM(w);
    let J = null;
    for (let it = 0; it < 5; it++) {
      const r = resid(M);
      if (!J || it === 3) J = VARS.map((k) => { const w2 = { ...w, [k]: w[k] + (w[k] > 0.5 ? -0.25 : 0.25) }; const M2 = evalM(w2); const h = w2[k] - w[k]; return FIT.map(([q, g]) => (M2[q] - M[q]) / h * g); });
      // (JᵀJ + λI) Δ = Jᵀ r
      const nV = VARS.length, A = [], b = [];
      for (let i = 0; i < nV; i++) { A.push(new Array(nV).fill(0)); b.push(0); for (let k = 0; k < r.length; k++) b[i] += J[i][k] * r[k]; for (let j = 0; j < nV; j++) for (let k = 0; k < r.length; k++) A[i][j] += J[i][k] * J[j][k]; A[i][i] += 2 + A[i][i] * 0.05; }
      const x = gauss(A, b);
      let moved = 0;
      VARS.forEach((k, i) => { const nv = clamp(w[k] + x[i], -1, 1); moved += Math.abs(nv - w[k]); w[k] = nv; });
      M = evalM(w);
      if (moved < 0.01) break;
    }
    return { w, M };
  }
  function gauss(A, b) {
    const n = b.length; A = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      const v = A[c][c] || 1e-9;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / v; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map((r, i) => r[n] / (r[i] || 1e-9));
  }

  // Zylindrische Höhenkarte für Riemen: r(θ, y) um eine Mittelachse je Höhe
  function radialSurf(D, P, y0, y1, pick, NT = 144, step = 0.5) {
    const rows = [], cs = [], ys = [];
    let prevC = null;
    for (let y = y0; y <= y1 + 1e-6; y += step) {
      const loops = slice(D, P, hplane(y), y - 1, y + 1);
      const loop = pick(loops, y, prevC);
      if (!loop) { rows.push(rows[rows.length - 1] || null); cs.push(prevC); ys.push(y); continue; }
      let zmin = Infinity, zmax = -Infinity, xmin = Infinity, xmax = -Infinity;
      for (const q of loop) { if (q[1] < zmin) zmin = q[1]; if (q[1] > zmax) zmax = q[1]; if (q[0] < xmin) xmin = q[0]; if (q[0] > xmax) xmax = q[0]; }
      const c = pick.center ? pick.center(y, loop) : [(xmin + xmax) / 2, (zmin + zmax) / 2];
      const row = new Float32Array(NT);
      for (let k = 0; k < NT; k++) {
        const th = k / NT * 2 * Math.PI, dx = Math.sin(th), dz = Math.cos(th);
        let best = Infinity;
        for (let i = 0; i < loop.length; i++) {
          const a = loop[i], b = loop[(i + 1) % loop.length];
          const ex = b[0] - a[0], ez = b[1] - a[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
          const ax = a[0] - c[0], az = a[1] - c[1];
          const t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
          if (t > 0 && u >= 0 && u <= 1 && t < best) best = t;
        }
        row[k] = best < Infinity ? best : (k ? row[k - 1] : 1);
      }
      rows.push(row); cs.push(c); ys.push(y); prevC = c;
    }
    for (let i = rows.length - 1; i >= 0; i--) if (!rows[i]) { rows[i] = rows[i + 1]; cs[i] = cs[i + 1]; }
    const idx = (y) => { const f = clamp((y - y0) / step, 0, rows.length - 1.0001); const i = Math.floor(f); return [i, f - i]; };
    return {
      ymin: y0, ymax: y1,
      c: (y) => { const [i, f] = idx(y); const a = cs[i], b = cs[i + 1] || a; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]; },
      r: (th, y) => {
        const [i, f] = idx(y);
        let u = (th / (2 * Math.PI)) * NT; u = ((u % NT) + NT) % NT; const k = Math.floor(u), g = u - k, k2 = (k + 1) % NT;
        const A = rows[i], B = rows[i + 1] || A;
        return lerp(lerp(A[k], A[k2], g), lerp(B[k], B[k2], g), f);
      },
    };
  }

  // Kompletter Körper für core.js
  function build(D, m, sex) {
    const t0 = Date.now();
    const { w, M } = fit(D, m, sex);
    const P = scaled(D, w, m.height);
    const { L: Lm } = measure(D, P);
    // Taille auf y = 0 legen
    const dy = -Lm.yW;
    for (let k = 1; k < P.length; k += 3) P[k] += dy;
    const { M: M2, L: L2 } = measure(D, P);
    const legL = joint(D, P, 'l-upper-leg');
    const yC = L2.crotch[1], yTop = Math.max(L2.jug[1] + 9, L2.c7[1] + 3);
    const torsoPick = (loops) => loopAround(loops, 0, L2.zc) || loops.sort((a, b) => b.length - a.length)[0];
    const T = radialSurf(D, P, yC + 0.5, yTop, torsoPick);
    T.bottom = true;
    const legPick = (sgn) => (loops) => { const cands = loops.filter((l) => { let sx = 0; for (const q of l) sx += q[0]; return Math.sign(sx) === sgn; }); return cands.sort((a, b) => b.length - a.length)[0] || null; };
    const thighs = [-1, 1].map((sgn) => radialSurf(D, P, yC - 32, yC - 0.5, legPick(sgn), 96));
    // Achselhöhe: höchste Höhe unter der Schulter, auf der die Arme getrennt geschnitten werden
    let yA = L2.yB + 6;
    for (let y = L2.aL[1] - 2; y > L2.yB; y -= 0.5) { if (slice(D, P, hplane(y), y - 1, y + 1).length >= 3) { yA = y; break; } }
    // Halsband-Höhe: schmalste horizontale Stelle des Halses über der Halsgrube
    const rN = m.neck / (2 * Math.PI);
    const ringLen = (y) => { const c = T.c(y), pts = []; for (let i = 0; i < 96; i++) { const th = i / 96 * 2 * Math.PI, r = T.r(th, y); pts.push([c[0] + r * Math.sin(th), c[1] + r * Math.cos(th)]); } return perim(hull(pts)); };
    let yN = L2.jug[1], bestN = Infinity;
    for (let y = L2.jug[1]; y < yTop - 1; y += 0.25) { const c = ringLen(y); if (c < bestN) { bestN = c; yN = y; } }
    // Schulterdach zwischen Hals und Schulterpunkt (für Träger über die Schulter)
    const target = (rN + Math.abs(L2.aL[0])) / 2;
    let ySh = L2.aL[1];
    for (let y = L2.aL[1] - 3; y < yTop; y += 0.25) { if (T.r(Math.PI / 2, y) <= target) { ySh = y; break; } }
    const L = { yN: yN - 2, yS: L2.aL[1], ySh, yA, yB: L2.yB, yUB: L2.yUB, yW: 0, yH: L2.yH, yC, yBot: yC + 0.5, yTop };
    const check = [['Brust', M2.bust, m.bust], ['Unterbrust', M2.underbust, m.underbust], ['Taille', M2.waist, m.waist], ['Hüfte', M2.hip, m.hip], ['Hals', M2.neck, m.neck],
      ['Oberschenkel', M2.thigh, m.thigh], ['Schulterbreite', M2.shoulder, m.shoulder], ['Rückenlänge', M2.backLen, m.backLen], ['Vordere Länge', M2.frontLen, m.frontLen],
      ['Brustpunktabstand', M2.bpDist, m.bpDist], ['Halsgrube–Brustpunkt', M2.bpHeight, m.bpHeight], ['Hüfttiefe', M2.hipDepth, m.hipDepth], ['Körpergröße', M2.height, m.height]];
    return { kind: 'mesh', m, L, surfs: { T, L: thighs[1], R: thighs[0] }, yTop, mesh: { pos: P, tri: D.tri }, weights: w, check, ms: Date.now() - t0, legX: legL[0] };
  }

  return { load, build, morph, measure, fit, VARS, slice, hplane };
})();
if (typeof module !== 'undefined') module.exports = MeshBody;
