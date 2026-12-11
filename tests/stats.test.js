// Pruebas de las estadísticas: por tipo, por semana y promedios, con sesiones inventadas.
import { byType, byWeek, summarize, allThrows, weekStart, averageMetrics } from "../stats.js";
import { METRICS } from "../metrics.js";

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

const at = (y, m, d, h = 18) => new Date(y, m - 1, d, h).getTime();
const th = (type, result, metrics = {}) => ({ id: Math.random().toString(36), tags: { ...(type && { type }), ...(result && { result }) }, metrics });
const series = [
  // Semana del lunes 30 nov 2026
  { id: "a", createdAt: at(2026, 12, 3), throws: [th("forehand", "complete", { handSpeed: 8, releaseCm: 20 }), th("forehand", "floated", { handSpeed: 10, releaseCm: 41 }), th("backhand", "complete", { handSpeed: 9 })] },
  // Semana del lunes 7 dic 2026 (recordedAt manda sobre createdAt)
  { id: "b", createdAt: at(2026, 12, 20), recordedAt: at(2026, 12, 7, 9), throws: [th("forehand", "complete"), th("forehand", "complete"), th(null, null)] },
  { id: "c", createdAt: at(2026, 12, 13, 22), throws: [th("hammer", "out", { stepLeg: "R" })] },
];
const all = allThrows(series);

test("La semana empieza el lunes (también si es domingo de noche)", () => {
  ok(weekStart(at(2026, 12, 13, 22)) === at(2026, 12, 7, 0), "domingo 13 → lunes 7");
  ok(weekStart(at(2026, 12, 7, 0)) === at(2026, 12, 7, 0), "lunes 7 → lunes 7");
});

test("Completos: solo cuentan los que tienen resultado", () => {
  const s = summarize(all);
  ok(s.n === 7 && s.withResult === 6, `n ${s.n}, con resultado ${s.withResult}`);
  ok(Math.abs(s.rate - 4 / 6) < 1e-9, `tasa ${s.rate}`);
  ok(summarize([th("forehand", null)]).rate === null, "sin resultados: sin tasa (no 0 %)");
});

test("Por tipo: en el orden de las etiquetas, los sin tipo al final", () => {
  const t = byType(all);
  ok(t.map((g) => g.type ?? "sin").join() === "backhand,forehand,hammer,sin", t.map((g) => g.type).join());
  const fh = t.find((g) => g.type === "forehand");
  ok(fh.n === 4 && fh.rate === 0.75, `forehand: ${fh.n}, ${fh.rate}`);
  ok(fh.avg.handSpeed === 9 && fh.avg.releaseCm === 30.5, JSON.stringify(fh.avg));
});

test("Por semana: la más reciente primero, con la fecha de grabación", () => {
  const w = byWeek(all);
  ok(w.length === 2, `${w.length} semanas`);
  ok(w[0].start === at(2026, 12, 7, 0) && w[0].n === 4, `semana 1: ${new Date(w[0].start)} n ${w[0].n}`);
  ok(w[1].start === at(2026, 11, 30, 0) && w[1].n === 3, `semana 2: ${new Date(w[1].start)} n ${w[1].n}`);
});

test("Promedios: la pierna del paso es la que más se repite, y se muestran redondeados", () => {
  const avg = averageMetrics([th(0, 0, { stepLeg: "L", releaseCm: 10 }), th(0, 0, { stepLeg: "R", releaseCm: 11 }), th(0, 0, { stepLeg: "R", releaseCm: null, releaseHeight: 0.4 })]);
  ok(avg.stepLeg === "R" && avg.releaseCm === 10.5, JSON.stringify(avg));
  const shown = METRICS.find((d) => d.id === "releaseHeight").value(avg);
  ok(shown === "entre cadera y hombro · +11 cm", shown);
});
