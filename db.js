// Sesiones guardadas en el celular (IndexedDB "ulti-throws"). Nunca el video: solo el esqueleto,
// los lanzamientos, sus medidas y tus etiquetas.
//
// Dos almacenes, para que la lista y las estadísticas abran rápido:
// - "series": la sesión sin los cuadros (lanzamientos, medidas, etiquetas). Se lee entera.
// - "frames": los cuadros del esqueleto, comprimidos. Solo se leen al abrir esa sesión.
//
// Ojo: en el iPhone, Safari borra los datos de una página que no abres en 7 días. Instalada en la
// pantalla de inicio no los borra. Para no perder nada: exportar un respaldo (backup.js).
const NAME = "ulti-throws";
let dbp = null;

// Otra base (solo para las pruebas, que no tocan tus datos).
export function connect(name = NAME) {
  dbp?.then((db) => db.close()).catch(() => {});
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("series", { keyPath: "id" });
      db.createObjectStore("frames", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("No se pudo abrir el almacenamiento del celular."));
    req.onblocked = () => reject(new Error("Cierra Ulti Throws en las otras pestañas y vuelve a intentarlo."));
  });
  return dbp;
}
const db = () => dbp ?? connect();

function run(stores, mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(stores, mode);
    let out;
    Promise.resolve(fn(...stores.map((s) => tx.objectStore(s)))).then((v) => (out = v));
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("No se pudo guardar (¿sin espacio en el celular?)."));
  }));
}
const req = (r) => new Promise((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))));

// ---------- Cuadros comprimidos ----------
// Float32 alcanza de sobra (los puntos vienen redondeados a 4 decimales) y pesa la mitad.
// NaN marca un cuadro sin cuerpo. Visibilidad en centésimas (0–100).
export function pack(frames) {
  const n = frames.length;
  const t = new Float64Array(n);
  const p = new Float32Array(n * 66).fill(NaN);
  const w = new Float32Array(n * 99).fill(NaN);
  const c = new Uint8Array(n * 33).fill(255);
  frames.forEach((f, i) => {
    t[i] = f.t;
    if (f.p) p.set(f.p, i * 66);
    if (f.w) w.set(f.w, i * 99);
    if (f.c) c.set(f.c.map((v) => Math.round(v * 100)), i * 33);
  });
  return { n, t, p, w, c };
}

const r4 = (v) => Math.round(v * 1e4) / 1e4;
export function unpack({ n, t, p, w, c }) {
  return Array.from({ length: n }, (_, i) => {
    const pi = Array.from(p.subarray(i * 66, i * 66 + 66), r4);
    const wi = Array.from(w.subarray(i * 99, i * 99 + 99), r4);
    const ci = Array.from(c.subarray(i * 33, i * 33 + 33), (v) => v / 100);
    return {
      t: t[i],
      p: Number.isNaN(pi[0]) ? null : pi,
      c: c[i * 33] === 255 ? null : ci,
      w: Number.isNaN(wi[0]) ? null : wi,
    };
  });
}

// ---------- Sesiones ----------

// La sesión sin los cuadros: lo que se lee para la lista y las estadísticas.
const summary = ({ frames, ...series }) => series;

// Sesión nueva (o importada): todo, cuadros incluidos.
export function saveSession(session) {
  return run(["series", "frames"], "readwrite", (series, frames) => {
    series.put(summary(session));
    frames.put({ id: session.id, ...pack(session.frames) });
  });
}

// Cambios en los lanzamientos (etiquetas, correcciones, mano): solo la parte liviana.
export function saveSeries(session) {
  return run(["series"], "readwrite", (series) => series.put(summary(session)));
}

// Todas las sesiones sin cuadros, de la más nueva a la más vieja.
export async function listSeries() {
  const all = await run(["series"], "readonly", (series) => req(series.getAll()));
  return all.sort((a, b) => (b.recordedAt ?? b.createdAt) - (a.recordedAt ?? a.createdAt));
}

export async function loadSession(id) {
  const [series, packed] = await run(["series", "frames"], "readonly", (s, f) => Promise.all([req(s.get(id)), req(f.get(id))]));
  if (!series) return null;
  return { ...series, frames: packed ? unpack(packed) : [] };
}

// Todas las sesiones completas, cuadros incluidos (para exportar el respaldo).
export async function loadAll() {
  const [series, packed] = await run(["series", "frames"], "readonly", (s, f) => Promise.all([req(s.getAll()), req(f.getAll())]));
  const frames = new Map(packed.map((p) => [p.id, p]));
  return series
    .sort((a, b) => (a.recordedAt ?? a.createdAt) - (b.recordedAt ?? b.createdAt))
    .map((s) => ({ ...s, frames: frames.has(s.id) ? unpack(frames.get(s.id)) : [] }));
}

export function deleteSession(id) {
  return run(["series", "frames"], "readwrite", (series, frames) => {
    series.delete(id);
    frames.delete(id);
  });
}

// Pide al navegador no borrar estos datos cuando falta espacio (si lo permite).
export function askToPersist() {
  return navigator.storage?.persist?.().catch(() => false) ?? Promise.resolve(false);
}
