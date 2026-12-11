// Medidas de cada lanzamiento, a partir del esqueleto (nunca del video).
//
// Se usan las coordenadas "mundo" de MediaPipe: metros, centradas en la cadera, con y hacia abajo y
// z hacia la cámara. Con una sola cámara la profundidad (z) es ESTIMADA: lo que depende de ella (la
// rotación de hombros y cadera) es lo menos preciso. Todas sirven para comparar tus lanzamientos
// entre sí y ver tu evolución; los centímetros son aproximados.
//
// Pensado para lo que viene: cada medida tiene un id fijo (los de METRICS) para guardarla, sacar
// estadísticas, reglas de errores ("releaseHeight alto → el disco flota") y comparar con un lanzador
// de referencia.
import { armSwaps } from "./throws.js";
import { frameIndexAt } from "./session.js";

// Puntos de MediaPipe Pose por lado.
const SIDE = {
  R: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28 },
  L: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27 },
};
// Izquierda ↔ derecha, para corregir los cuadros en que MediaPipe confundió los lados.
const MIRROR = Array.from({ length: 33 }, (_, i) => i);
for (let a = 1; a < 33; a++) {
  const b = a <= 6 ? (a <= 3 ? a + 3 : a - 3) : a % 2 ? a + 1 : a - 1;
  MIRROR[a] = b;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const dist = (a, b) => len(sub(a, b));
const deg = (rad) => (rad * 180) / Math.PI;
// Ángulo en b del triángulo a-b-c (grados, 180 = recto).
function angleAt(a, b, c) {
  const u = sub(a, b);
  const v = sub(c, b);
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (len(u) * len(v) || 1);
  return deg(Math.acos(Math.max(-1, Math.min(1, cos))));
}
// Dirección de una línea (de a a b) vista desde arriba (plano x-z), en grados.
const yaw = (a, b) => deg(Math.atan2(b[2] - a[2], b[0] - a[0]));
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : null;
};
const round = (v, k = 0) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** k) / 10 ** k);

// Cuerpo de cada cuadro con los lados corregidos y suavizado con el cuadro anterior y el siguiente
// (el detector tiembla ~1 cm): { t, w: [[x,y,z] × 33], p: [[x,y] × 33] | null } o null.
const bodyCache = new WeakMap();
function body(session) {
  const hit = bodyCache.get(session.frames);
  if (hit?.hand === session.hand) return hit.list;
  const { frames } = session;
  const swaps = armSwaps(frames, session.hand);
  const fixed = frames.map((f, i) => {
    if (!f.w) return null;
    const map = swaps[i] ? MIRROR : MIRROR.map((_, j) => j);
    return {
      t: f.t,
      w: map.map((j) => [f.w[3 * j], f.w[3 * j + 1], f.w[3 * j + 2]]),
      p: f.p ? map.map((j) => [f.p[2 * j], f.p[2 * j + 1]]) : null,
    };
  });
  const list = fixed.map((b, i) => {
    if (!b) return null;
    const win = [fixed[i - 1], b, fixed[i + 1]].filter((x) => x && Math.abs(x.t - b.t) <= 0.15);
    const avg = (key, j, k) => win.reduce((s, x) => s + x[key][j][k], 0) / win.length;
    return {
      t: b.t,
      w: b.w.map((_, j) => [avg("w", j, 0), avg("w", j, 1), avg("w", j, 2)]),
      p: b.p && win.every((x) => x.p) ? b.p.map((_, j) => [avg("p", j, 0), avg("p", j, 1)]) : b.p,
    };
  });
  bodyCache.set(frames, { hand: session.hand, list });
  return list;
}

// Las medidas de un lanzamiento. Las que no se pueden calcular (cuerpo no visto) quedan en null.
export function measure(session, th) {
  const B = body(session);
  const { frames } = session;
  const S = SIDE[session.hand] ?? SIDE.R;
  const O = S === SIDE.R ? SIDE.L : SIDE.R;
  const inRange = (t0, t1) => B.map((b, i) => (b && b.t >= t0 - 1e-6 && b.t <= t1 + 1e-6 ? i : -1)).filter((i) => i >= 0);

  // Cuadro de la suelta (o el vecino, si justo ahí no se vio el cuerpo).
  const k = frameIndexAt(frames, th.release);
  const r = [k, k - 1, k + 1].find((i) => B[i]);
  const covered = inRange(th.start - 0.5, th.end);
  const expected = frames.filter((f) => f.t >= th.start - 0.5 && f.t <= th.end).length || 1;
  const m = { handSpeed: th.peak ?? null, coverage: round(covered.length / expected, 2) };
  if (r == null) return m;
  const w = B[r].w;

  // 1. Altura de la suelta: 0 = mano a la altura de la cadera, 1 = a la del hombro (lado que lanza).
  const hipY = w[S.hip][1];
  const span = hipY - w[S.shoulder][1];
  m.releaseHeight = span > 0.05 ? round((hipY - w[S.wrist][1]) / span, 2) : null;
  m.releaseCm = round((hipY - w[S.wrist][1]) * 100);

  // 2. Base en la suelta: distancia entre tobillos, también en largos de pierna.
  const base = (i) => dist(B[i].w[27], B[i].w[28]);
  const leg = median(covered.map((i) => (dist(B[i].w[23], B[i].w[25]) + dist(B[i].w[25], B[i].w[27]) + dist(B[i].w[24], B[i].w[26]) + dist(B[i].w[26], B[i].w[28])) / 2));
  m.baseCm = round(base(r) * 100);
  m.baseLegs = leg ? round(base(r) / leg, 2) : null;

  // 3. Pivote: cuánto se abre la base antes de soltar (desde la base más cerrada del último 1,5 s)
  //    y en cuánto tiempo (del 20 % al 90 % de la apertura).
  const pre = inRange(th.release - 1.5, th.release - 0.1);
  let stepFrom = pre[0] ?? r;
  if (pre.length >= 3) {
    const lo = pre.reduce((a, i) => (base(i) < base(a) ? i : a), pre[0]);
    stepFrom = lo;
    const open = base(r) - base(lo);
    m.pivotCm = round(Math.max(0, open) * 100);
    if (open >= 0.08) {
      const path = inRange(B[lo].t, th.release);
      const from = path.find((i) => base(i) > base(lo) + 0.2 * open);
      const to = path.find((i) => base(i) >= base(lo) + 0.9 * open);
      const secs = from != null && to != null ? B[to].t - B[from].t : null;
      m.pivotTime = secs != null ? round(Math.max(secs, 1 / (session.fps || 30)), 2) : null;
      m.pivotSpeed = m.pivotTime ? round(open / m.pivotTime, 1) : null;
    }
  }

  // 4. Rodillas en la suelta: flexión (0° = recta) de la pierna que da el paso y de la de pivote.
  //    La del paso es el tobillo que más se movió en la imagen (la cámara está quieta).
  const travel = (j) => (B[r].p && B[stepFrom].p ? Math.hypot(B[r].p[j][0] - B[stepFrom].p[j][0], B[r].p[j][1] - B[stepFrom].p[j][1]) : 0);
  const stepSide = travel(O.ankle) > travel(S.ankle) ? O : S;
  const pivotSide = stepSide === S ? O : S;
  const flex = (side) => round(180 - angleAt(w[side.hip], w[side.knee], w[side.ankle]));
  m.stepLeg = stepSide === SIDE.R ? "R" : "L";
  m.kneeStep = flex(stepSide);
  m.kneePivot = flex(pivotSide);

  // 5. Hombros vs cadera (vistos desde arriba): la mayor separación durante el armado y la suelta,
  //    y cuánto giran los hombros en todo el lanzamiento. Depende de la profundidad: aproximado.
  const windup = inRange(th.start - 0.5, th.release);
  const seps = windup.map((i) => wrap(yaw(B[i].w[11], B[i].w[12]) - yaw(B[i].w[23], B[i].w[24])));
  m.separation = seps.length ? round(Math.max(...seps.map(Math.abs))) : null;
  let prevYaw = null;
  let acc = 0;
  const turn = covered.map((i) => {
    const y = yaw(B[i].w[11], B[i].w[12]);
    acc += prevYaw == null ? y : wrap(y - prevYaw);
    prevYaw = y;
    return acc;
  });
  m.shoulderTurn = turn.length ? round(Math.max(...turn) - Math.min(...turn)) : null;

  // 6. Remate: cuánto se estira el brazo después de soltar (100 % = brazo completamente estirado).
  const arm = median(covered.map((i) => dist(B[i].w[S.shoulder], B[i].w[S.elbow]) + dist(B[i].w[S.elbow], B[i].w[S.wrist])));
  const post = inRange(th.release, Math.min(th.end + 0.3, th.release + 0.5));
  m.reach = arm && post.length ? round(Math.min(1, Math.max(...post.map((i) => dist(B[i].w[S.shoulder], B[i].w[S.wrist]))) / arm), 2) : null;
  return m;
}

// Cómo se muestran (también los promedios de las estadísticas, por eso se redondea aquí).
// Mismo orden en pantalla; id = clave en las medidas guardadas.
const num = (v, k = 0) => v.toFixed(k).replace(".", ",");
function heightWords(h) {
  if (h < -0.15) return "bajo la cadera";
  if (h < 0.3) return "a la altura de la cadera";
  if (h < 0.75) return "entre cadera y hombro";
  if (h < 1.15) return "a la altura del hombro";
  return "sobre el hombro";
}
const LEG = { R: "derecha", L: "izquierda" };

export const METRICS = [
  {
    id: "handSpeed",
    label: "Velocidad de la mano",
    value: (m) => (m.handSpeed == null ? null : `≈ ${num(m.handSpeed, 1)} m/s`),
    help: "En la suelta, respecto de tu cadera. Más rápida = más distancia y más giro.",
  },
  {
    id: "releaseHeight",
    label: "Altura de la suelta",
    value: (m) => (m.releaseHeight == null ? null : `${heightWords(m.releaseHeight)} · ${m.releaseCm >= 0 ? "+" : "−"}${Math.abs(Math.round(m.releaseCm))} cm`),
    help: "Dónde está la mano al soltar, respecto de tu cadera.",
  },
  {
    id: "baseCm",
    label: "Base en la suelta",
    value: (m) => (m.baseCm == null ? null : `≈ ${Math.round(m.baseCm)} cm${m.baseLegs ? ` · ${num(m.baseLegs, 1)}× tu pierna` : ""}`),
    help: "Distancia entre tus pies al soltar.",
  },
  {
    id: "pivotCm",
    label: "Pivote",
    value: (m) => (m.pivotCm == null ? null : m.pivotTime ? `≈ ${Math.round(m.pivotCm)} cm en ${num(m.pivotTime, 2)} s` : `casi sin paso (${Math.round(m.pivotCm)} cm)`),
    help: "Cuánto abres la base con el paso antes de soltar, y en cuánto tiempo.",
  },
  {
    id: "kneeStep",
    label: "Rodillas",
    value: (m) => (m.kneeStep == null ? null : `paso ${Math.round(m.kneeStep)}° · pivote ${Math.round(m.kneePivot)}°`),
    help: (m) => `Cuánto se doblan al soltar (0° = recta). Paso con la ${LEG[m.stepLeg] ?? "—"}.`,
  },
  {
    id: "separation",
    label: "Hombros vs. cadera",
    value: (m) => (m.separation == null ? null : `separación ${Math.round(m.separation)}° · giro ${Math.round(m.shoulderTurn)}°`),
    help: "Cuánto se adelantan o atrasan los hombros respecto de la cadera, y cuánto giran. Aproximado: la cámara de lado estima la profundidad.",
  },
  {
    id: "reach",
    label: "Remate",
    value: (m) => (m.reach == null ? null : `brazo al ${Math.round(m.reach * 100)} %`),
    help: "Cuánto se estira el brazo después de soltar (100 % = estirado del todo).",
  },
];
