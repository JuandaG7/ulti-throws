// Etiquetas de cada lanzamiento: qué lanzaste, en qué condiciones y cómo salió. Las pones tú.
//
// Pensado para lo que viene: los ids (type, curve…) y los valores ("forehand", "io"…) son fijos
// porque se guardan. Con ellos salen las estadísticas por tipo, las reglas de errores leen las
// medidas según el tipo (un forehand y un hammer no se juzgan igual) y, con suficientes
// lanzamientos etiquetados, la app podrá aprender a reconocer el tipo sola.
// Las etiquetas se guardan en th.tags = { type: "forehand", curve: "io", ... } (solo las puestas).

export const TAGS = [
  {
    id: "type",
    label: "Tipo",
    options: [
      { v: "backhand", label: "Backhand", short: "BH" },
      { v: "forehand", label: "Forehand", short: "FH" },
      { v: "hammer", label: "Hammer", short: "HM" },
      { v: "scoober", label: "Scoober", short: "SC" },
      { v: "thumber", label: "Thumber", short: "TH" },
      { v: "offhand", label: "Mano contraria", short: "MC" },
      { v: "other", label: "Otro", short: "OT" },
    ],
  },
  {
    id: "curve",
    label: "Curva",
    options: [
      { v: "io", label: "IO" },
      { v: "flat", label: "Plano" },
      { v: "oi", label: "OI" },
    ],
  },
  {
    id: "length",
    label: "Distancia",
    options: [
      { v: "short", label: "Corto" },
      { v: "long", label: "Largo" },
    ],
  },
  {
    id: "wind",
    label: "Viento",
    options: [
      { v: "none", label: "Nada" },
      { v: "with", label: "A favor" },
      { v: "against", label: "En contra" },
      { v: "cross", label: "Cruzado" },
    ],
  },
  {
    id: "result",
    label: "Resultado",
    options: [
      { v: "complete", label: "Completo", tone: "good" },
      { v: "floated", label: "Flotó", tone: "warn" },
      { v: "fell", label: "Se cayó", tone: "bad" },
      { v: "out", label: "Afuera", tone: "bad" },
    ],
  },
];

export const TAGS_BY_ID = Object.fromEntries(TAGS.map((g) => [g.id, g]));
// Lo que suele repetirse en una serie (el resultado no: cada lanzamiento sale distinto).
const REPEATS = ["type", "curve", "length", "wind"];

export const option = (id, v) => TAGS_BY_ID[id]?.options.find((o) => o.v === v) ?? null;

// Poner una etiqueta; tocar la misma otra vez la quita.
export function setTag(th, id, v) {
  if (!option(id, v)) return;
  const tags = { ...th.tags };
  if (tags[id] === v) delete tags[id];
  else tags[id] = v;
  th.tags = tags;
}

// "Igual que el anterior": copia tipo, curva, distancia y viento; el resultado queda como estaba.
export function copyTags(from, to) {
  const tags = { ...to.tags };
  for (const id of REPEATS) {
    if (from.tags?.[id]) tags[id] = from.tags[id];
    else delete tags[id];
  }
  to.tags = tags;
}

export const hasRepeatTags = (th) => REPEATS.some((id) => th.tags?.[id]);
