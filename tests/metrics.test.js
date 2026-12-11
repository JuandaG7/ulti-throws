// Pruebas de las medidas con un cuerpo inventado cuyas medidas conocemos de antemano: un lanzador
// derecho que da un paso con la pierna derecha, gira los hombros 90° y suelta con la mano a media
// altura entre cadera y hombro. Coordenadas como las de MediaPipe: metros, y hacia abajo.
import { measure, METRICS } from "../metrics.js";

export const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, msg: err.message });
  }
}
function ok(cond, what) {
  if (!cond) throw new Error(what);
}
const close = (v, want, tol, what) => ok(v != null && Math.abs(v - want) <= tol, `${what}: ${v}, esperaba ${want} ± ${tol}`);

const FPS = 30;
const T = 2; // suelta
const lerp = (a, b, s) => a + (b - a) * Math.max(0, Math.min(1, s));

function pose(t) {
  const P = Array.from({ length: 33 }, () => [0, -0.6, 0]); // cara y manos sin uso: arriba
  const step = (t - (T - 0.6)) / 0.3; // paso con la derecha entre T-0,6 y T-0,3 s
  const turn = lerp(30, -60, (t - (T - 0.3)) / 0.3); // hombros de +30° (armado) a -60° (suelta)
  const a = (turn * Math.PI) / 180;
  P[11] = [-0.2 * Math.cos(a), -0.5, -0.2 * Math.sin(a)];
  P[12] = [0.2 * Math.cos(a), -0.5, 0.2 * Math.sin(a)];
  P[23] = [-0.1, 0, 0];
  P[24] = [0.1, 0, 0];
  P[25] = [-0.12, 0.45, 0];
  P[27] = [-0.15, 0.9, 0];
  P[26] = [lerp(0.1, 0.3, step), lerp(0.45, 0.4, step), 0];
  P[28] = [lerp(0.15, 0.3, step), lerp(0.9, 0.85, step), 0];
  // Brazo derecho (30 + 30 cm): doblado hasta poco después de soltar, luego estirado del todo.
  const sh = P[12];
  const bent = t <= T + 0.1;
  P[14] = [sh[0] + 0.3, sh[1], sh[2]];
  P[16] = bent ? [sh[0] + 0.3, sh[1] + 0.25, sh[2] + Math.sqrt(0.3 ** 2 - 0.25 ** 2)] : [sh[0] + 0.6, sh[1], sh[2]];
  P[13] = [P[11][0] - 0.3, -0.5, 0];
  P[15] = [P[11][0] - 0.3, -0.2, 0];
  return P;
}

function session() {
  const frames = [];
  for (let k = 0; k < 3 * FPS; k++) {
    const t = k / FPS;
    const P = pose(t);
    frames.push({ t, w: P.flat(), p: P.flatMap(([x, y]) => [x / 2 + 0.5, y / 2 + 0.5]), c: new Array(33).fill(0.9) });
  }
  return { hand: "R", fps: FPS, frames, throws: [] };
}
const s = session();
const m = measure(s, { release: T, start: T - 0.3, end: T + 0.3, peak: 9.4 });

test("Altura de la suelta: mano a media altura entre cadera y hombro (0,5 · +25 cm)", () => {
  close(m.releaseHeight, 0.5, 0.03, "altura");
  close(m.releaseCm, 25, 2, "cm sobre la cadera");
});

test("Base y pivote: de 30 a 45 cm, abriendo en ~0,2 s", () => {
  close(m.baseCm, 45, 2, "base en la suelta");
  close(m.pivotCm, 15, 2, "pivote");
  close(m.pivotTime, 0.21, 0.08, "tiempo del pivote");
});

test("Rodillas: la del paso (derecha) 27°, la de pivote casi recta", () => {
  ok(m.stepLeg === "R", `pierna del paso: ${m.stepLeg}`);
  close(m.kneeStep, 27, 2, "rodilla del paso");
  ok(m.kneePivot <= 5, `rodilla de pivote: ${m.kneePivot}`);
});

test("Hombros vs. cadera: separación ~60° y giro de 90°", () => {
  close(m.separation, 60, 5, "separación");
  close(m.shoulderTurn, 90, 4, "giro");
});

test("Remate: el brazo llega a estirarse del todo (100 %)", () => close(m.reach, 1, 0.03, "remate"));

test("Si MediaPipe confunde los lados en la suelta, mide igual el lado correcto", () => {
  const sw = session();
  const MIRROR = (j) => (j >= 7 ? (j % 2 ? j + 1 : j - 1) : j <= 3 ? (j ? j + 3 : 0) : j - 3);
  for (const f of sw.frames.filter((f) => f.t > T - 0.1 && f.t < T + 0.25)) {
    // MediaPipe cambia los lados a la vez en la imagen y en 3D.
    const w = f.w.slice();
    const p = f.p.slice();
    for (let j = 0; j < 33; j++) {
      for (let k = 0; k < 3; k++) f.w[3 * j + k] = w[3 * MIRROR(j) + k];
      for (let k = 0; k < 2; k++) f.p[2 * j + k] = p[2 * MIRROR(j) + k];
    }
  }
  const m2 = measure(sw, { release: T, start: T - 0.3, end: T + 0.3, peak: 9.4 });
  close(m2.releaseHeight, 0.5, 0.05, "altura");
  close(m2.kneeStep, 27, 3, "rodilla del paso");
});

test("Sin cuerpo en la suelta: no se rompe y deja las medidas vacías", () => {
  const empty = { hand: "R", fps: FPS, frames: Array.from({ length: 30 }, (_, k) => ({ t: k / FPS, p: null, c: null, w: null })), throws: [] };
  const m3 = measure(empty, { release: 0.5, start: 0.3, end: 0.7, peak: null });
  ok(m3.releaseHeight == null && m3.coverage === 0, JSON.stringify(m3));
  ok(METRICS.every((d) => d.value(m3) == null), "sin medidas, la pantalla no muestra valores");
});

test("En pantalla: cada medida con su texto", () => {
  const rows = METRICS.map((d) => d.value(m));
  ok(rows.every((v) => typeof v === "string" && v.length), JSON.stringify(rows));
  ok(rows[1].startsWith("entre cadera y hombro"), rows[1]);
});
