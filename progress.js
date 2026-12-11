// Pestaña Progreso: tus estadísticas (por tipo y por semana, medidas promedio), tus sesiones
// guardadas y el respaldo (exportar / importar). Todo sale de lo guardado en este celular (db.js);
// los cálculos están en stats.js y el formato del respaldo en backup.js.
import { icon } from "./icons.js";
import { listSeries, deleteSession, loadAll, saveSession } from "./db.js";
import { buildBackup, backupFileName, parseBackup, planImport } from "./backup.js";
import { allThrows, byType, byWeek, summarize, sessionDate } from "./stats.js";
import { METRICS } from "./metrics.js";
import { option } from "./tags.js";

let filter = "all"; // tipo elegido ("all" = todos)

const pct = (rate) => (rate == null ? "—" : `${Math.round(rate * 100)} %`);
const dayFmt = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit" });
const shortFmt = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Barra de % de completos (el número va escrito al lado: no depende del color).
const bar = (rate) => `<span class="bar" aria-hidden="true"><span style="width: ${rate == null ? 0 : Math.round(rate * 100)}%"></span></span>`;

// onGone(id): esa sesión se borró o la reemplazó un respaldo (si está abierta, hay que cerrarla).
export async function renderProgress(el, { onOpen, onGone }) {
  el.innerHTML = `<header class="page-head"><h1 class="display">Progreso</h1><p class="muted small">Cargando…</p></header>`;
  let list;
  try {
    list = await listSeries();
  } catch (err) {
    console.error(err);
    el.innerHTML = `<header class="page-head"><h1 class="display">Progreso</h1></header>
      <p class="banner warn">${icon("alert")}<span>No pudimos leer tus sesiones: ${esc(err.message ?? "error del celular")}.</span></p>`;
    return;
  }
  const draw = () => {
    el.innerHTML = page(list);
    el.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => {
      filter = b.dataset.filter;
      draw();
    }));
    el.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => onOpen(b.dataset.open)));
    el.querySelectorAll("[data-delete]").forEach((b) => b.addEventListener("click", async () => {
      const s = list.find((x) => x.id === b.dataset.delete);
      if (!confirm(`¿Borrar la sesión "${s.name}" del ${dayFmt.format(sessionDate(s))}? Se borran sus lanzamientos, medidas y etiquetas, y no se puede deshacer.`)) return;
      await deleteSession(s.id);
      list = list.filter((x) => x.id !== s.id);
      onGone(s.id);
      draw();
    }));
    el.querySelector("[data-export]")?.addEventListener("click", () => exportAll(el));
    el.querySelector("[data-import]").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const said = await importFile(file, list, onGone);
      if (said.changed) list = await listSeries();
      draw();
      status(el, said.text, said.error);
    });
  };
  draw();
}

const status = (el, text, error = false) => {
  const p = el.querySelector("[data-backup-status]");
  p.textContent = text;
  p.classList.toggle("error-text", error);
};

async function exportAll(el) {
  const btn = el.querySelector("[data-export]");
  btn.classList.add("disabled");
  status(el, "Preparando el respaldo…");
  try {
    const sessions = await loadAll();
    const name = backupFileName();
    const blob = new Blob([JSON.stringify(buildBackup(sessions))], { type: "application/json" });
    const how = await deliver(blob, name);
    const size = `${(blob.size / 1e6).toFixed(1).replace(".", ",")} MB`;
    status(el, how === "cancelled" ? "No se exportó." : `Listo: ${name} (${sessions.length} ${sessions.length === 1 ? "sesión" : "sesiones"}, ${size}). Guárdalo en Archivos o iCloud.`);
  } catch (err) {
    console.error(err);
    status(el, `No se pudo exportar: ${err.message ?? "error del celular"}.`, true);
  } finally {
    btn.classList.remove("disabled");
  }
}

// En el celular, la hoja de compartir (Guardar en Archivos, AirDrop…); en la computadora, una descarga.
async function deliver(blob, name) {
  const file = new File([blob], name, { type: "application/json" });
  if (window.matchMedia?.("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return "shared";
    } catch (err) {
      if (err.name === "AbortError") return "cancelled";
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return "downloaded";
}

async function importFile(file, list, onGone) {
  try {
    const { sessions, bad } = parseBackup(await file.text());
    const plan = planImport(list, sessions);
    for (const s of [...plan.add, ...plan.update]) await saveSession(s);
    plan.update.forEach((s) => onGone(s.id));
    const parts = [
      plan.add.length && `${plan.add.length} ${plan.add.length === 1 ? "nueva" : "nuevas"}`,
      plan.update.length && `${plan.update.length} ${plan.update.length === 1 ? "actualizada" : "actualizadas"}`,
      plan.same && `${plan.same} ya ${plan.same === 1 ? "estaba" : "estaban"}`,
    ].filter(Boolean);
    const text = sessions.length
      ? `Importado: ${parts.join(", ")}.${bad ? ` ${bad} ${bad === 1 ? "sesión dañada no se pudo leer" : "sesiones dañadas no se pudieron leer"}.` : ""}`
      : "Ese respaldo no trae sesiones que se puedan leer.";
    return { text, error: !sessions.length, changed: plan.add.length + plan.update.length > 0 };
  } catch (err) {
    return { text: err.message, error: true, changed: false };
  }
}

function page(list) {
  const head = `<header class="page-head"><h1 class="display">Progreso</h1>
    <p class="muted small">Tus lanzamientos guardados en este celular.</p></header>`;
  if (!list.length) {
    return `${head}<section class="card empty">
      <p>Todavía no hay sesiones guardadas.</p>
      <p class="muted small">Graba una serie en <a class="link" href="#lanzar">Lanzar</a>: se guarda sola, y aquí verás cómo te va por tipo de lanzamiento y semana a semana. ¿Vienes de otro celular? Importa tu respaldo abajo.</p>
    </section>${backup(0)}${installNote()}`;
  }
  const all = allThrows(list);
  const types = byType(all);
  if (filter !== "all" && !types.some((g) => String(g.type) === filter)) filter = "all";
  const chosen = filter === "all" ? all : all.filter((th) => String(th.tags?.type ?? null) === filter);
  const total = summarize(chosen);
  const sessions = new Set(chosen.map((th) => th.seriesId)).size;
  const label = filter === "all" ? null : types.find((g) => String(g.type) === filter).label;

  return `${head}
    <div class="tag-row" role="group" aria-label="Tipo de lanzamiento">
      <button type="button" class="tag-chip" data-filter="all" aria-pressed="${filter === "all"}">Todos</button>
      ${types.map((g) => `<button type="button" class="tag-chip" data-filter="${g.type}" aria-pressed="${filter === String(g.type)}">${g.label}</button>`).join("")}
    </div>

    <section class="tiles">
      <div class="tile"><span class="tile-value num">${total.n}</span><span class="tile-label">lanzamientos</span></div>
      <div class="tile"><span class="tile-value num">${pct(total.rate)}</span><span class="tile-label">completos${total.withResult ? ` (de ${total.withResult})` : ""}</span></div>
      <div class="tile"><span class="tile-value num">${sessions}</span><span class="tile-label">${sessions === 1 ? "sesión" : "sesiones"}</span></div>
    </section>
    ${total.withResult < total.n ? `<p class="small muted">El % de completos cuenta solo los lanzamientos con resultado: etiquétalos en cada sesión.</p>` : ""}

    ${filter === "all" ? `<section>
      <h2 class="section-title">Por tipo</h2>
      <div class="card rows">${types.map((g) => `
        <button type="button" class="stat-row" data-filter="${g.type}">
          <span class="stat-name">${g.label}</span>
          <span class="stat-n muted small">${g.n}</span>
          ${bar(g.rate)}<span class="stat-pct num">${pct(g.rate)}</span>
        </button>`).join("")}
      </div>
    </section>` : ""}

    <section>
      <h2 class="section-title">Semana a semana${label ? ` · ${label}` : ""}</h2>
      <div class="card rows">${byWeek(chosen).map((w) => `
        <div class="stat-row">
          <span class="stat-name">${shortFmt.format(w.start)} – ${shortFmt.format(w.end)}</span>
          <span class="stat-n muted small">${w.n}</span>
          ${bar(w.rate)}<span class="stat-pct num">${pct(w.rate)}</span>
          ${w.avg.handSpeed != null ? `<span class="stat-extra small muted">mano ≈ ${w.avg.handSpeed.toFixed(1).replace(".", ",")} m/s</span>` : ""}
        </div>`).join("")}
      </div>
    </section>

    <section>
      <h2 class="section-title">Medidas promedio${label ? ` · ${label}` : ""}</h2>
      ${averages(total.avg, filter)}
    </section>

    <section>
      <h2 class="section-title">Tus sesiones</h2>
      <div class="card rows">${list.map(sessionRow).join("")}</div>
    </section>
    ${backup(list.length)}
    ${installNote()}`;
}

function averages(avg, filter) {
  const rows = METRICS.map((d) => ({ d, v: d.value(avg) })).filter((x) => x.v);
  if (!rows.length) return `<p class="muted small">Todavía no hay medidas.</p>`;
  return `<div class="card metrics plain"><dl>${rows.map(({ d, v }) => `<div><dt>${d.label}</dt><dd class="num">${v}</dd></div>`).join("")}</dl>
    ${filter === "all" ? `<p class="small muted">Mezcla todos los tipos: elige uno arriba para comparar lanzamientos parecidos.</p>` : ""}</div>`;
}

function sessionRow(s) {
  const throws = s.throws ?? [];
  const sum = summarize(throws);
  const types = [...new Set(throws.map((th) => option("type", th.tags?.type)?.short).filter(Boolean))].join(" · ");
  const when = sessionDate(s);
  return `<div class="session-row">
    <button type="button" class="session-open" data-open="${s.id}">
      <span class="session-when">${dayFmt.format(when)} · ${timeFmt.format(when)}</span>
      <span class="session-name">${esc(s.name)}</span>
      <span class="small muted">${throws.length} ${throws.length === 1 ? "lanzamiento" : "lanzamientos"}${types ? ` · ${types}` : ""}${sum.withResult ? ` · ${pct(sum.rate)} completos` : ""}</span>
    </button>
    <button type="button" class="icon-btn" data-delete="${s.id}" aria-label="Borrar la sesión ${esc(s.name)}">${icon("trash")}</button>
  </div>`;
}

function backup(n) {
  return `<section>
    <h2 class="section-title">Respaldo</h2>
    <div class="card backup">
      <p class="small muted">Todas tus sesiones en un archivo, para no perderlas o pasarlas a otro celular. Lleva el esqueleto, los lanzamientos y tus etiquetas; el video no.</p>
      ${n ? `<button type="button" class="btn primary block" data-export>Exportar ${n === 1 ? "la sesión" : `las ${n} sesiones`}</button>` : ""}
      <label class="btn secondary block">Importar un respaldo<input type="file" accept=".json,application/json" hidden data-import></label>
      <p class="small" data-backup-status role="status"></p>
    </div>
  </section>`;
}

// En el iPhone, Safari borra los datos de una página que no abres en 7 días; instalada, no.
function installNote() {
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone;
  return installed ? "" : `<p class="banner warn">${icon("alert")}<span>Instala Ulti Throws en tu pantalla de inicio (Safari: Compartir → Agregar a inicio). Si no, Safari puede borrar tus sesiones si pasas 7 días sin abrirla. Y exporta un respaldo de vez en cuando.</span></p>`;
}
