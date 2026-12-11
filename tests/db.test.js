// Pruebas del guardado en el celular, en una base aparte ("ulti-throws-pruebas") que se borra al
// terminar: nunca tocan tus sesiones.
import { connect, saveSession, saveSeries, listSeries, loadSession, deleteSession, pack, unpack } from "../db.js";

export const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, msg: err.message });
  }
}
function ok(cond, what) {
  if (!cond) throw new Error(what);
}

const frame = (t, body = true) => ({
  t,
  p: body ? Array.from({ length: 66 }, (_, i) => Math.round(((i * 0.0137 + t) % 1) * 1e4) / 1e4) : null,
  c: body ? Array.from({ length: 33 }, (_, i) => (i % 10) / 10) : null,
  w: body ? Array.from({ length: 99 }, (_, i) => Math.round(Math.sin(i + t) * 1e4) / 1e4) : null,
});
const session = (id, when) => ({
  v: 1, id, createdAt: when, name: `serie ${id}`, hand: "R", duration: 2, w: 720, h: 1280, fps: 30,
  frames: [frame(0), frame(1 / 30, false), frame(2 / 30)],
  throws: [{ id: "t1", release: 0.5, start: 0.3, end: 0.8, peak: 9.1, auto: true, metrics: { handSpeed: 9.1 }, tags: { type: "forehand" } }],
});

await test("Comprimir y descomprimir los cuadros deja el esqueleto igual", () => {
  const frames = session("x", 0).frames;
  const back = unpack(pack(frames));
  ok(JSON.stringify(back) === JSON.stringify(frames), "los cuadros cambiaron al comprimir");
});

const NAME = "ulti-throws-pruebas";
await new Promise((r) => { const q = indexedDB.deleteDatabase(NAME); q.onsuccess = q.onerror = q.onblocked = r; });
const handle = connect(NAME);

await test("Guardar, listar (la más nueva primero) y abrir una sesión con sus cuadros", async () => {
  await saveSession(session("vieja", 1000));
  await saveSession(session("nueva", 2000));
  const list = await listSeries();
  ok(list.map((s) => s.id).join() === "nueva,vieja", list.map((s) => s.id).join());
  ok(!("frames" in list[0]), "la lista no debería traer los cuadros");
  const s = await loadSession("vieja");
  ok(s.frames.length === 3 && s.frames[1].p === null && s.frames[0].w.length === 99, "cuadros");
  ok(s.throws[0].tags.type === "forehand" && s.throws[0].metrics.handSpeed === 9.1, "lanzamientos");
});

await test("Cambiar etiquetas guarda solo la parte liviana y no borra los cuadros", async () => {
  const s = await loadSession("nueva");
  s.throws[0].tags = { type: "backhand", result: "complete" };
  await saveSeries(s);
  const again = await loadSession("nueva");
  ok(again.throws[0].tags.type === "backhand" && again.frames.length === 3, JSON.stringify(again.throws[0].tags));
});

await test("Borrar una sesión borra también sus cuadros", async () => {
  await deleteSession("vieja");
  ok((await listSeries()).length === 1 && (await loadSession("vieja")) === null, "sigue ahí");
});

// Se cierra y se borra la base de pruebas (la tuya nunca se abrió).
(await handle).close();
indexedDB.deleteDatabase(NAME);
