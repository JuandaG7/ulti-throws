// Pruebas de la detección de lanzamientos con movimientos inventados (no hay video real todavía):
// una muñeca que se mueve como en un lanzamiento, a 30 cuadros por segundo, con ruido del detector.
import { detectThrows, markRelease, removeThrow, throwNear, DETECT } from "../throws.js";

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

const FPS = 30;
// Ruido fijo (siempre el mismo): ±1 cm, como el temblor del detector.
let seed = 7;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;

// Un lanzamiento en T: la mano sale rápido hacia adelante (pico en T) y vuelve despacio al reposo.
const swing = (t, T, size = 0.5) => size * (Math.tanh((t - T) / 0.06) - Math.tanh((t - T - 0.9) / 0.4));

// Sesión inventada. throwsAt: momentos de los lanzamientos; arm: "R" o "L" (brazo que se mueve).
function fakeSession({ seconds = 7, throwsAt = [1.5, 3.5, 5.5], arm = "R", size = 0.5, hand = arm, edit } = {}) {
  seed = 7;
  const frames = [];
  for (let k = 0; k < seconds * FPS; k++) {
    const t = k / FPS;
    const w = new Array(99).fill(0).map(() => noise());
    const put = (i, x, y, z) => ((w[3 * i] += x), (w[3 * i + 1] += y), (w[3 * i + 2] += z));
    const go = throwsAt.reduce((s, T) => s + swing(t, T, size), 0);
    // Reposo: muñeca derecha adelante a la derecha, izquierda al otro lado, codos más arriba.
    put(16, 0.25 + (arm === "R" ? go : 0), 0.05, -0.1);
    put(14, 0.2 + (arm === "R" ? go / 2 : 0), -0.2, -0.05);
    put(15, -0.25 + (arm === "L" ? go : 0), 0.05, 0.1);
    put(13, -0.2 + (arm === "L" ? go / 2 : 0), -0.2, 0.05);
    frames.push({ t, p: null, c: new Array(33).fill(0.9), w });
  }
  const session = { hand, frames, throws: [] };
  edit?.(frames);
  session.throws = detectThrows(session);
  return session;
}
const near = (a, b, tol = 1.5 / FPS) => Math.abs(a - b) <= tol;
const list = (s) => s.throws.map((th) => th.release.toFixed(2)).join(", ") || "ninguno";

test("Encuentra los 3 lanzamientos de la serie, con la suelta a ±1 cuadro", () => {
  const s = fakeSession();
  ok(s.throws.length === 3, `encontró: ${list(s)}`);
  [1.5, 3.5, 5.5].forEach((T, i) => ok(near(s.throws[i].release, T), `suelta ${i + 1} en ${s.throws[i].release.toFixed(3)} s, esperaba ${T}`));
  ok(s.throws.every((th) => th.auto && th.peak > DETECT.minPeak), "cada uno con su velocidad pico");
});

test("El armado empieza antes de la suelta y el remate termina después", () => {
  const s = fakeSession();
  for (const th of s.throws) {
    ok(th.start < th.release && th.release < th.end, `ventana ${th.start}–${th.end} no rodea ${th.release}`);
    ok(th.release - th.start <= DETECT.maxBefore + 1e-9 && th.end - th.release <= DETECT.maxAfter + 1e-9, "ventana demasiado larga");
  }
});

test("Una finta suave no cuenta como lanzamiento", () => {
  // Lanzamientos fuertes en 1,5 y 5,5; en 3,5 solo una finta (la mano se mueve 5 veces menos).
  const s = fakeSession({
    throwsAt: [1.5, 5.5],
    edit: (frames) => frames.forEach((f) => (f.w[3 * 16] += swing(f.t, 3.5, 0.1))),
  });
  ok(s.throws.length === 2, `encontró: ${list(s)}`);
});

test("Mano quieta toda la serie: ningún lanzamiento", () => {
  const s = fakeSession({ throwsAt: [] });
  ok(s.throws.length === 0, `encontró: ${list(s)}`);
});

test("Si el detector confunde izquierda y derecha unos cuadros, no inventa un lanzamiento", () => {
  const s = fakeSession({
    throwsAt: [1, 5],
    edit: (frames) => {
      // Entre 2,7 y 3,2 s (lejos de los lanzamientos) MediaPipe intercambia los brazos.
      for (const f of frames.filter((f) => f.t > 2.7 && f.t < 3.2)) {
        for (const [a, b] of [[16, 15], [14, 13]]) {
          for (let k = 0; k < 3; k++) [f.w[3 * a + k], f.w[3 * b + k]] = [f.w[3 * b + k], f.w[3 * a + k]];
        }
      }
    },
  });
  ok(s.throws.length === 2, `encontró: ${list(s)}`);
});

test("Zurdo: con mano izquierda mira la muñeca izquierda", () => {
  ok(fakeSession({ arm: "L", hand: "L" }).throws.length === 3, "no encontró los 3 con la izquierda");
  ok(fakeSession({ arm: "L", hand: "R" }).throws.length === 0, "la derecha quieta no debería lanzar");
});

test("Cuadros sin cuerpo o con la muñeca tapada: no se rompe y sigue encontrando", () => {
  const s = fakeSession({
    edit: (frames) => {
      frames.filter((f) => f.t > 3.0 && f.t < 3.15).forEach((f) => (f.w = null)); // en el armado del 2.º
      frames.filter((f) => f.t > 4.3 && f.t < 4.5).forEach((f) => (f.c[16] = 0.05)); // muñeca tapada
    },
  });
  ok(s.throws.length === 3, `encontró: ${list(s)}`);
  const empty = { hand: "R", frames: Array.from({ length: 60 }, (_, k) => ({ t: k / FPS, p: null, c: null, w: null })), throws: [] };
  ok(detectThrows(empty).length === 0, "sin cuerpo debería dar cero");
});

test("Corregir a mano: mover la suelta, agregar uno nuevo y quitar", () => {
  const s = fakeSession();
  const idx = (t) => s.frames.findIndex((f) => near(f.t, t, 0.5 / FPS));
  const moved = markRelease(s, idx(1.6));
  ok(s.throws.length === 3 && near(moved.release, 1.6, 0.02) && !moved.auto, "mover: debería quedar el mismo, en 1,6 s y marcado a mano");
  const added = markRelease(s, idx(6.5));
  ok(s.throws.length === 4 && s.throws.at(-1) === added && !added.auto, "agregar: debería sumar uno al final");
  ok(added.start < added.release && added.end > added.release, "el nuevo también tiene armado y remate");
  ok(throwNear(s, 3.4)?.release === s.throws[1].release && throwNear(s, 2.5) === null, "throwNear: el cercano, o ninguno entre lanzamientos");
  removeThrow(s, added.id);
  ok(s.throws.length === 3, "quitar");
});
