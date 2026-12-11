// Pruebas de las etiquetas: que los valores guardados sean estables y que poner, quitar y copiar
// funcione como se espera.
import { TAGS, setTag, copyTags, hasRepeatTags, option } from "../tags.js";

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

test("Etiquetas: las del plan, sin ids ni valores repetidos", () => {
  ok(TAGS.map((g) => g.id).join() === "type,curve,length,wind,result", TAGS.map((g) => g.id).join());
  for (const g of TAGS) {
    const vs = g.options.map((o) => o.v);
    ok(new Set(vs).size === vs.length, `${g.id} tiene valores repetidos`);
  }
  for (const v of ["backhand", "forehand", "hammer", "scoober"]) ok(option("type", v), `falta el tipo ${v}`);
  ok(["io", "flat", "oi"].every((v) => option("curve", v)), "curva: IO, plano, OI");
  ok(["complete", "floated", "fell", "out"].every((v) => option("result", v)), "resultados");
});

test("Poner una etiqueta, cambiarla y quitarla tocándola otra vez", () => {
  const th = {};
  setTag(th, "type", "forehand");
  setTag(th, "type", "backhand");
  ok(th.tags.type === "backhand", "cambiar");
  setTag(th, "type", "backhand");
  ok(!("type" in th.tags), "quitar");
  setTag(th, "type", "inventado");
  setTag(th, "nada", "x");
  ok(Object.keys(th.tags).length === 0, "valores que no existen no se guardan");
});

test("Igual que el anterior: copia tipo, curva, distancia y viento, no el resultado", () => {
  const prev = { tags: { type: "forehand", curve: "io", wind: "against", result: "complete" } };
  const th = { tags: { length: "long", result: "out" } };
  copyTags(prev, th);
  ok(th.tags.type === "forehand" && th.tags.curve === "io" && th.tags.wind === "against", JSON.stringify(th.tags));
  ok(!("length" in th.tags), "la distancia se copia también cuando el anterior no la tenía");
  ok(th.tags.result === "out", "el resultado queda el suyo");
  ok(hasRepeatTags(th) && !hasRepeatTags({ tags: { result: "out" } }) && !hasRepeatTags({}), "hasRepeatTags");
});
