// Sesión de video: una serie de lanzamientos grabada de una vez. Es la unidad que se guarda.
// Pensada para lo que viene: detectar cada lanzamiento, medirlo, etiquetarlo, reglas de errores,
// comparar con un lanzador de referencia y reconocer el tipo con tus videos etiquetados.
//
// Sesión: {
//   v: 1, id, createdAt, updatedAt (último cambio tuyo), recordedAt? (fecha del video), name, hand: "R"|"L", duration (s), w, h (px del video), fps (cuadros distintos/s),
//   frames: [{ t (s), p: [x, y] × 33 (imagen, 0–1) | null, c: [visibilidad 0–1] × 33 | null,
//              w: [x, y, z] × 33 (mundo, metros, centrado en la cadera) | null }],
//   throws: [{ id, release (s, la suelta), start, end (armado y remate, s), peak (m/s de la mano),
//              auto (lo encontró la app o se corrigió a mano), metrics: {...} (ver metrics.js),
//              tags: { type, curve, length, wind, result } (ver tags.js) }]
// }
// El video nunca se guarda: solo el esqueleto. Pesa poco y no expone imágenes tuyas.
import { uid } from "./store.js";

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const r2 = (v) => Math.round(v * 100) / 100;

export function createSession({ raw, name, hand, video }) {
  return {
    v: 1,
    id: uid(),
    createdAt: Date.now(),
    name,
    hand,
    duration: video.duration,
    w: video.videoWidth,
    h: video.videoHeight,
    fps: Math.round(raw.fps ?? 30),
    frames: raw.map((f) => ({
      t: r4(f.t),
      p: f.landmarks ? f.landmarks.flatMap((l) => [r4(l.x), r4(l.y)]) : null,
      c: f.landmarks ? f.landmarks.map((l) => r2(l.visibility ?? 1)) : null,
      w: f.world ? f.world.flatMap((l) => [r4(l.x), r4(l.y), r4(l.z)]) : null,
    })),
    throws: [],
  };
}

// Qué tan bien se vio el cuerpo: porcentaje de cuadros con esqueleto.
export function detectedShare(session) {
  const n = session.frames.length;
  return n ? session.frames.filter((f) => f.p).length / n : 0;
}

// Cuadro más cercano a un tiempo (búsqueda binaria: los cuadros están ordenados por t).
export function frameIndexAt(frames, t) {
  if (!frames.length) return -1;
  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (frames[m].t < t) lo = m;
    else hi = m;
  }
  return Math.abs(frames[lo].t - t) <= Math.abs(frames[hi].t - t) ? lo : hi;
}

export const point2D = (f, i) => (f?.p ? { x: f.p[2 * i], y: f.p[2 * i + 1] } : null);
