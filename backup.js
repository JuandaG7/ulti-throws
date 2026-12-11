// Respaldo: todas tus sesiones en un archivo JSON, para no perderlas o pasarlas a otro celular.
// Lleva el esqueleto, los lanzamientos y tus etiquetas; nunca el video.
//
// Al importar, todo se revisa (un archivo puede venir dañado o ser de otra app) y las medidas se
// recalculan desde el esqueleto: así siempre salen con la versión actual de metrics.js.
import { option } from "./tags.js";
import { measure } from "./metrics.js";
import { uid } from "./store.js";

export const FORMAT = 1;

export function buildBackup(sessions, now = Date.now()) {
  return { app: "ulti-throws", format: FORMAT, exportedAt: now, sessions };
}

export function backupFileName(now = Date.now()) {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, "0");
  return `ulti-throws-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

// Lee un respaldo. Devuelve { sessions, bad } (bad = sesiones dañadas que se saltaron) o lanza un
// error que se puede mostrar tal cual.
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Ese archivo no es un respaldo de Ulti Throws.");
  }
  if (data?.app !== "ulti-throws") {
    throw new Error(typeof data?.app === "string" ? `Ese archivo es de otra app (${data.app}), no de Ulti Throws.` : "Ese archivo no es un respaldo de Ulti Throws.");
  }
  if (!(data.format <= FORMAT)) throw new Error("Ese respaldo es de una versión más nueva de Ulti Throws: actualiza la app y vuelve a intentarlo.");
  const sessions = [];
  let bad = 0;
  for (const raw of Array.isArray(data.sessions) ? data.sessions : []) {
    const s = cleanSession(raw);
    if (s) sessions.push(s);
    else bad++;
  }
  return { sessions, bad };
}

const num = (v) => typeof v === "number" && Number.isFinite(v);
const nums = (a, n) => a == null || (Array.isArray(a) && a.length === n && a.every(num));
const pos = (v, fallback) => (num(v) && v > 0 ? v : fallback);

// Sesión revisada: solo los campos conocidos y con el tipo correcto, o null si no sirve.
function cleanSession(raw) {
  if (!raw || typeof raw.id !== "string" || !raw.id || !Array.isArray(raw.frames) || !raw.frames.length) return null;
  if (!raw.frames.every((f) => f && num(f.t) && nums(f.p, 66) && nums(f.c, 33) && nums(f.w, 99))) return null;
  const frames = raw.frames.map((f) => ({ t: f.t, p: f.p ?? null, c: f.c ?? null, w: f.w ?? null }));
  const createdAt = num(raw.createdAt) ? raw.createdAt : Date.now();
  const s = {
    v: 1,
    id: raw.id,
    createdAt,
    updatedAt: num(raw.updatedAt) ? raw.updatedAt : createdAt,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.slice(0, 120) : "Sesión",
    hand: raw.hand === "L" ? "L" : "R",
    duration: pos(raw.duration, frames.at(-1).t),
    w: pos(raw.w, 1080),
    h: pos(raw.h, 1920),
    fps: pos(raw.fps, 30),
    frames,
    throws: [],
  };
  if (num(raw.recordedAt)) s.recordedAt = raw.recordedAt;
  s.throws = (Array.isArray(raw.throws) ? raw.throws : [])
    .filter((th) => th && num(th.release))
    .map((th) => ({
      id: typeof th.id === "string" && th.id ? th.id : uid(),
      release: th.release,
      start: num(th.start) ? th.start : th.release - 0.6,
      end: num(th.end) ? th.end : th.release + 0.4,
      peak: num(th.peak) ? th.peak : null,
      auto: th.auto !== false,
      tags: Object.fromEntries(Object.entries(th.tags ?? {}).filter(([id, v]) => option(id, v))),
    }))
    .sort((a, b) => a.release - b.release);
  for (const th of s.throws) th.metrics = measure(s, th);
  return s;
}

// Qué hacer con cada sesión importada, comparando con las del celular (por id):
// nueva → se agrega; la del archivo se cambió después → reemplaza; si no → ya estaba, no se toca.
export function planImport(existing, incoming) {
  const have = new Map(existing.map((s) => [s.id, s]));
  const plan = { add: [], update: [], same: 0 };
  for (const s of incoming) {
    const ex = have.get(s.id);
    if (!ex) plan.add.push(s);
    else if ((s.updatedAt ?? 0) > (ex.updatedAt ?? ex.createdAt ?? 0)) plan.update.push(s);
    else plan.same++;
  }
  return plan;
}
