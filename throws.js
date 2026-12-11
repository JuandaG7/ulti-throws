// Detectar cada lanzamiento de la serie y el momento de la suelta.
//
// Idea: al soltar el disco, la mano va a su máxima velocidad. Medimos la velocidad de la muñeca del
// brazo que lanza respecto de la cadera (coordenadas "mundo" de MediaPipe: metros, centradas en la
// cadera, así el paso del pivote no cuenta) y cada pico fuerte es un lanzamiento.
//
// Los umbrales de DETECT son ESTIMADOS, todavía sin probar con videos reales: si la app se salta
// lanzamientos o inventa alguno, se ajustan aquí. Y siempre se puede corregir a mano (markRelease).
import { uid } from "./store.js";

export const DETECT = {
  minPeak: 3, // m/s: una mano más lenta que esto no está lanzando (estimado)
  relPeak: 0.35, // y el pico debe ser ≥ 35 % del lanzamiento más rápido de la serie: descarta fintas suaves
  minGap: 1.2, // s: entre dos lanzamientos hay que recoger el disco y armarse; más cerca = el mismo
  maxSpeed: 30, // m/s: más que esto es un salto del detector, no la mano
  maxDt: 0.15, // s: si faltan cuadros por más tiempo, ahí no se calcula velocidad
  minVis: 0.2, // visibilidad mínima de la muñeca (0–1) para usar ese cuadro
  edge: 0.25, // el armado empieza y el remate termina cuando la mano baja a 25 % de su velocidad pico
  maxBefore: 1, // s: el armado no se busca más atrás que esto
  maxAfter: 0.7, // s: ni el remate más adelante
};

// Índices de MediaPipe Pose: muñeca y codo de cada lado.
const SIDE = { R: { wrist: 16, elbow: 14 }, L: { wrist: 15, elbow: 13 } };
const world = (f, i) => [f.w[3 * i], f.w[3 * i + 1], f.w[3 * i + 2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const r2 = (v) => Math.round(v * 100) / 100;

// De lado, MediaPipe a veces confunde el brazo izquierdo con el derecho por unos cuadros. Para cada
// cuadro: true si hay que intercambiar los lados (muñeca y codo quedan mucho más cerca de donde estaba
// el otro brazo), false si no, null si no se vio el cuerpo. Sin esto, cada confusión parecería un
// lanzamiento. metrics.js lo usa también para medir siempre el lado correcto.
export function armSwaps(frames, hand) {
  const me = SIDE[hand] ?? SIDE.R;
  const other = me === SIDE.R ? SIDE.L : SIDE.R;
  let prev = null;
  return frames.map((f) => {
    if (!f.w) return null;
    let mine = [world(f, me.wrist), world(f, me.elbow)];
    let theirs = [world(f, other.wrist), world(f, other.elbow)];
    let swapped = false;
    if (prev) {
      const keep = dist(mine[0], prev.mine[0]) + dist(mine[1], prev.mine[1]) + dist(theirs[0], prev.theirs[0]) + dist(theirs[1], prev.theirs[1]);
      const swap = dist(theirs[0], prev.mine[0]) + dist(theirs[1], prev.mine[1]) + dist(mine[0], prev.theirs[0]) + dist(mine[1], prev.theirs[1]);
      if (swap < keep * 0.5) {
        [mine, theirs] = [theirs, mine];
        swapped = true;
      }
    }
    prev = { mine, theirs };
    return swapped;
  });
}

// Posición de la muñeca que lanza, cuadro a cuadro (null si no se ve o está tapada).
export function wristTrack(frames, hand) {
  const me = SIDE[hand] ?? SIDE.R;
  const other = me === SIDE.R ? SIDE.L : SIDE.R;
  const swaps = armSwaps(frames, hand);
  return frames.map((f, i) => {
    if (swaps[i] == null) return null;
    const k = swaps[i] ? other.wrist : me.wrist;
    const vis = f.c ? f.c[k] : 1;
    return vis < DETECT.minVis ? null : { t: f.t, p: world(f, k) };
  });
}

// Velocidad de la muñeca (m/s) en cada cuadro, o null donde no se puede calcular.
// Diferencia centrada (cuadro anterior y siguiente) y mediana de 3: un cuadro suelto con un salto
// del detector no arma un pico.
const speedCache = new WeakMap();
export function wristSpeed(frames, hand) {
  const hit = speedCache.get(frames);
  if (hit?.hand === hand) return hit.s;
  const tr = wristTrack(frames, hand);
  const raw = tr.map((a, i) => {
    const b = tr[i - 1] ?? a;
    const c = tr[i + 1] ?? a;
    if (!a || b === c || c.t - b.t > 2 * DETECT.maxDt) return null;
    const v = dist(c.p, b.p) / (c.t - b.t);
    return v > DETECT.maxSpeed ? null : v;
  });
  const s = raw.map((v, i) => {
    if (v == null) return null;
    const win = [raw[i - 1], v, raw[i + 1]].filter((x) => x != null).sort((x, y) => x - y);
    return win.length === 3 ? win[1] : v;
  });
  speedCache.set(frames, { hand, s });
  return s;
}

// Busca los lanzamientos de la sesión. Devuelve [{ id, release, start, end, peak, auto }] en orden.
// release = momento de la suelta (s, el cuadro con la mano más rápida); start/end = armado y remate;
// peak = velocidad de la mano en la suelta (m/s, respecto de la cadera); auto = lo encontró la app.
export function detectThrows(session) {
  const { frames } = session;
  const s = wristSpeed(frames, session.hand);
  const top = Math.max(0, ...s.filter((v) => v != null));
  const floor = Math.max(DETECT.minPeak, DETECT.relPeak * top);
  const isPeak = (i) => s[i] != null && s[i] >= floor && (s[i - 1] ?? 0) <= s[i] && (s[i + 1] ?? 0) <= s[i];
  const candidates = s.map((_, i) => i).filter(isPeak).sort((a, b) => s[b] - s[a]);
  const picked = [];
  for (const i of candidates) {
    if (picked.every((j) => Math.abs(frames[j].t - frames[i].t) >= DETECT.minGap)) picked.push(i);
  }
  return picked.sort((a, b) => a - b).map((i) => makeThrow(session, i, true));
}

function makeThrow(session, i, auto) {
  const { frames } = session;
  const s = wristSpeed(frames, session.hand);
  const t = frames[i].t;
  // Hacia atrás y hacia adelante mientras la mano siga rápida (sobre DETECT.edge del pico).
  const cut = (s[i] ?? 0) * DETECT.edge;
  let a = i;
  while (a > 0 && s[a - 1] != null && s[a - 1] > cut && t - frames[a - 1].t <= DETECT.maxBefore) a--;
  let b = i;
  while (b < frames.length - 1 && s[b + 1] != null && s[b + 1] > cut && frames[b + 1].t - t <= DETECT.maxAfter) b++;
  // Sin velocidad que seguir (marcado a mano donde no se vio la mano): una ventana típica.
  const start = a < i ? frames[a].t : Math.max(0, t - 0.6);
  const end = b > i ? frames[b].t : Math.min(frames.at(-1).t, t + 0.4);
  return { id: uid(), release: t, start, end, peak: s[i] == null ? null : r2(s[i]), auto };
}

// El lanzamiento cuya suelta está cerca de t (a menos de medio DETECT.minGap), o null.
export function throwNear(session, t) {
  let best = null;
  for (const th of session.throws) {
    const d = Math.abs(th.release - t);
    if (d < DETECT.minGap / 2 && (!best || d < Math.abs(best.release - t))) best = th;
  }
  return best;
}

// Corrección a mano: la suelta está en el cuadro `index`. Si ya hay un lanzamiento cerca, se mueve
// su suelta aquí; si no, se agrega uno nuevo. Devuelve el lanzamiento.
export function markRelease(session, index) {
  const t = session.frames[index].t;
  const near = throwNear(session, t);
  const th = makeThrow(session, index, false);
  if (near) Object.assign(near, { release: th.release, start: th.start, end: th.end, peak: th.peak, auto: false });
  else session.throws.push(th);
  session.throws.sort((a, b) => a.release - b.release);
  return near ?? th;
}

export function removeThrow(session, id) {
  session.throws = session.throws.filter((th) => th.id !== id);
}
