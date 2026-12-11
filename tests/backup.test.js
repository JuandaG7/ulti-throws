// Pruebas del respaldo: que lo exportado se pueda volver a importar igual, que se rechacen archivos
// que no son de Ulti Throws y que al importar no se pisen cambios más nuevos.
import { buildBackup, parseBackup, planImport, backupFileName } from "../backup.js";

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
function throws(fn, text) {
  try {
    fn();
  } catch (err) {
    if (err.message.includes(text)) return;
    throw new Error(`error distinto: ${err.message}`);
  }
  throw new Error("no dio error");
}

const frame = (t) => ({
  t,
  p: Array.from({ length: 66 }, (_, i) => ((i * 7 + t * 30) % 100) / 100),
  c: Array.from({ length: 33 }, () => 0.9),
  w: Array.from({ length: 99 }, (_, i) => Math.round(Math.sin(i + t) * 1e4) / 1e4),
});
const session = (id, updatedAt = 1000) => ({
  v: 1, id, createdAt: 1000, updatedAt, recordedAt: 900, name: `serie ${id}`, hand: "L", duration: 1, w: 720, h: 1280, fps: 30,
  frames: Array.from({ length: 30 }, (_, k) => frame(k / 30)),
  throws: [{ id: "t1", release: 0.5, start: 0.3, end: 0.8, peak: 7.5, auto: false, metrics: {}, tags: { type: "hammer", result: "out" } }],
});

test("Exportar e importar deja las sesiones iguales (y recalcula las medidas)", () => {
  const { sessions, bad } = parseBackup(JSON.stringify(buildBackup([session("a"), session("b")])));
  ok(bad === 0 && sessions.length === 2, `sesiones ${sessions.length}, dañadas ${bad}`);
  const [a] = sessions;
  const orig = session("a");
  for (const k of ["id", "createdAt", "updatedAt", "recordedAt", "name", "hand", "duration", "w", "h", "fps"]) ok(a[k] === orig[k], `${k}: ${a[k]} ≠ ${orig[k]}`);
  ok(JSON.stringify(a.frames) === JSON.stringify(orig.frames), "los cuadros cambiaron");
  const th = a.throws[0];
  ok(th.id === "t1" && th.release === 0.5 && th.auto === false && th.tags.type === "hammer" && th.tags.result === "out", JSON.stringify(th));
  ok(th.metrics && "releaseHeight" in th.metrics, "medidas recalculadas");
});

test("Rechaza archivos que no son respaldos de Ulti Throws", () => {
  throws(() => parseBackup("hola"), "no es un respaldo");
  throws(() => parseBackup(JSON.stringify({ app: "ulti-coach", entries: [] })), "otra app (ulti-coach)");
  throws(() => parseBackup(JSON.stringify({ sessions: [] })), "no es un respaldo");
  throws(() => parseBackup(JSON.stringify({ app: "ulti-throws", format: 99, sessions: [] })), "más nueva");
});

test("Salta las sesiones dañadas y limpia lo desconocido", () => {
  const broken = session("rota");
  broken.frames[3].w = [1, 2, 3];
  const odd = session("rara");
  odd.throws[0].tags = { type: "volcadora", result: "complete", inventada: "x" };
  odd.hand = "Z";
  odd.extra = "<script>";
  const { sessions, bad } = parseBackup(JSON.stringify(buildBackup([broken, odd, { id: 3 }])));
  ok(bad === 2 && sessions.length === 1, `válidas ${sessions.length}, dañadas ${bad}`);
  const s = sessions[0];
  ok(JSON.stringify(s.throws[0].tags) === '{"result":"complete"}', JSON.stringify(s.throws[0].tags));
  ok(s.hand === "R" && !("extra" in s), "mano por defecto y sin campos extra");
});

test("Importar: agrega las nuevas, reemplaza solo si el archivo tiene cambios más nuevos", () => {
  const phone = [{ id: "a", updatedAt: 2000 }, { id: "b", updatedAt: 2000 }];
  const plan = planImport(phone, [session("a", 1500), session("b", 3000), session("c", 1000)]);
  ok(plan.add.map((s) => s.id).join() === "c", "nuevas");
  ok(plan.update.map((s) => s.id).join() === "b", "actualizadas");
  ok(plan.same === 1, "la del celular es más nueva: no se pisa");
});

test("Nombre del archivo con la fecha", () => {
  ok(backupFileName(new Date(2026, 11, 3, 18).getTime()) === "ulti-throws-2026-12-03.json", backupFileName(new Date(2026, 11, 3, 18).getTime()));
});
