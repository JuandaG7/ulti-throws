// Estadísticas de tus lanzamientos guardados: por tipo y por semana.
// Funciones puras (reciben las sesiones, no leen nada): fáciles de probar y de reusar más adelante
// (reglas de errores, comparar con un lanzador de referencia).
import { TAGS_BY_ID } from "./tags.js";

const DAY = 86400000;

// Cuándo se grabó la sesión (si se sabe) o cuándo se analizó.
export const sessionDate = (s) => s.recordedAt ?? s.createdAt;

// Lunes 00:00 (hora local) de la semana de `ms`.
export function weekStart(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

// Todos los lanzamientos de todas las sesiones, cada uno con su fecha.
export function allThrows(seriesList) {
  return seriesList.flatMap((s) => (s.throws ?? []).map((th) => ({ ...th, at: sessionDate(s), seriesId: s.id })));
}

// Promedio de las medidas: los números se promedian (sin contar los que faltan); la pierna del
// paso, la que más se repite.
export function averageMetrics(throws) {
  const out = {};
  const ms = throws.map((th) => th.metrics).filter(Boolean);
  const keys = new Set(ms.flatMap((m) => Object.keys(m)));
  for (const k of keys) {
    const vals = ms.map((m) => m[k]).filter((v) => v != null);
    if (!vals.length) continue;
    if (typeof vals[0] === "number") out[k] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
    else {
      const count = {};
      for (const v of vals) count[v] = (count[v] ?? 0) + 1;
      out[k] = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
    }
  }
  return out;
}

// Resumen de un grupo de lanzamientos. rate = completos / los que tienen resultado (null si ninguno).
export function summarize(throws) {
  const results = {};
  for (const th of throws) {
    const r = th.tags?.result;
    if (r) results[r] = (results[r] ?? 0) + 1;
  }
  const withResult = Object.values(results).reduce((a, b) => a + b, 0);
  return {
    n: throws.length,
    withResult,
    results,
    rate: withResult ? (results.complete ?? 0) / withResult : null,
    avg: averageMetrics(throws),
  };
}

// Por tipo, en el orden de las etiquetas; los que no tienen tipo, al final.
export function byType(throws) {
  const groups = [...TAGS_BY_ID.type.options, { v: null, label: "Sin tipo", short: "—" }].map((o) => ({
    type: o.v,
    label: o.label,
    short: o.short,
    list: throws.filter((th) => (th.tags?.type ?? null) === o.v),
  }));
  return groups.filter((g) => g.list.length).map(({ list, ...g }) => ({ ...g, ...summarize(list) }));
}

// Por semana, de la más reciente a la más vieja (solo semanas con lanzamientos).
export function byWeek(throws, max = 12) {
  const weeks = new Map();
  for (const th of throws) {
    const k = weekStart(th.at);
    if (!weeks.has(k)) weeks.set(k, []);
    weeks.get(k).push(th);
  }
  return [...weeks.entries()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, max)
    .map(([start, list]) => ({ start, end: start + 6 * DAY, ...summarize(list) }));
}
