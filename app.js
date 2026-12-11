// Ulti Throws. Fase 1: grabar o subir un video, detectar la pose cuadro a cuadro y verla encima
// del video, en cámara lenta y cuadro por cuadro (paso 1); encontrar cada lanzamiento y su suelta,
// con corrección a mano (paso 2), sus medidas (paso 3) y tus etiquetas (paso 4); todo se guarda en
// el celular y la pestaña Progreso muestra tus sesiones y estadísticas (paso 5).
// Una sesión guardada se ve sin video (solo el esqueleto), salvo que vuelvas a elegir el video.
import { icon } from "./icons.js";
import { prefs, savePrefs } from "./store.js";
import { createSession, detectedShare, frameIndexAt } from "./session.js";
import { drawSkeleton, fitCanvas } from "./skeleton.js";
import { detectThrows, markRelease, removeThrow, throwNear } from "./throws.js";
import { measure, METRICS } from "./metrics.js";
import { TAGS, setTag, copyTags, hasRepeatTags, option } from "./tags.js";
import { saveSession, saveSeries, loadSession, askToPersist } from "./db.js";
import { renderProgress } from "./progress.js";

const MAX_SECONDS = 90; // una serie de ~5 lanzamientos cabe en menos de un minuto
const SAMPLE_FPS = 30; // cuadros analizados por segundo de video
const SPEEDS = [
  { v: 1, label: "1×" },
  { v: 0.5, label: "½×" },
  { v: 0.25, label: "¼×" },
  { v: 0.125, label: "⅛×" },
];

const view = document.getElementById("view");
const $ = (sel) => view.querySelector(sel);

let pose = null; // módulo ./pose.js (se carga al entrar: MediaPipe pesa)
let landmarker = null;
let session = null; // la sesión analizada que se está viendo
let busy = false;
let cancelled = false;
let showSkeleton = true;
let stopAt = null; // "Ver desde el armado": dónde pausar (fin del remate)
let shownDetail = null; // qué lanzamiento muestra el panel (para no rearmarlo en cada cuadro)
// Reloj del reproductor. Con video manda el video; una sesión guardada no tiene video y avanza
// con este reloj propio (mismas velocidades, mismo cuadro a cuadro).
let hasVideo = false;
const clock = { t: 0, playing: false, last: 0 };

const secs = (t) => t.toFixed(2).replace(".", ",");

// ---------- Pantalla ----------

function render() {
  const { hand } = prefs();
  view.innerHTML = `
    <div class="tab" data-tab="lanzar">
    <header class="page-head">
      <h1 class="display">Lanzamientos</h1>
      <p class="muted small">Graba una serie de lanzamientos y mira tu cuerpo cuadro a cuadro.</p>
    </header>

    <section class="card capture">
      <ul class="tips">
        <li><strong>Cámara de lado</strong>, a la altura de la cadera, apoyada y quieta.</li>
        <li><strong>Cuerpo entero</strong> en el cuadro, de pies a cabeza, con margen.</li>
        <li>Una serie de <strong>~5 lanzamientos</strong> seguidos, en menos de ${MAX_SECONDS} s.</li>
      </ul>

      <div class="field">
        <span class="eyebrow">Lanzas con la mano</span>
        <div class="segmented wide">
          <label><input type="radio" name="hand" value="R" ${hand === "R" ? "checked" : ""}><span>Derecha</span></label>
          <label><input type="radio" name="hand" value="L" ${hand === "L" ? "checked" : ""}><span>Izquierda</span></label>
        </div>
      </div>

      <div class="pick-row">
        <label class="btn primary block" data-pick>${icon("camera")} Grabar
          <input type="file" accept="video/*" capture="environment" hidden data-file>
        </label>
        <label class="btn secondary block" data-pick>${icon("video")} Elegir de la galería
          <input type="file" accept="video/*" hidden data-file>
        </label>
      </div>

      <div class="analysis" data-analysis hidden>
        <p class="small" data-status></p>
        <progress value="0" max="1" data-progress></progress>
        <button type="button" class="btn ghost block" data-act="cancel">Cancelar</button>
      </div>
      <p class="small error-text" data-error hidden></p>
    </section>

    <section class="player" data-player hidden>
      <div class="section-title-row">
        <h2 class="section-title" data-title>Tu video</h2>
        <button type="button" class="chip-toggle" data-act="skeleton" aria-pressed="true">Esqueleto</button>
      </div>
      <div class="banner" data-novideo hidden>${icon("video")}<span>Sesión guardada: ves solo tu esqueleto.
        <label class="link">Agregar el video<input type="file" accept="video/*" hidden data-attach></label> para verlo debajo.</span></div>
      <div class="stage" data-stage>
        <video playsinline muted preload="auto" data-video></video>
        <canvas data-canvas></canvas>
      </div>
      <div class="transport">
        <button type="button" class="icon-btn" data-act="prev" aria-label="Cuadro anterior">${icon("stepBack")}</button>
        <button type="button" class="play-btn" data-act="play" aria-label="Reproducir">${icon("play")}</button>
        <button type="button" class="icon-btn" data-act="next" aria-label="Cuadro siguiente">${icon("stepFwd")}</button>
      </div>
      <div class="scrub">
        <input type="range" min="0" max="1" step="0.001" value="0" aria-label="Posición del video" data-scrub>
        <div class="marks" data-marks aria-hidden="true"></div>
      </div>
      <p class="small muted readout num" data-readout></p>
      <div class="card throws">
        <span class="eyebrow" data-throws-title>Lanzamientos</span>
        <div class="throw-list" data-throws></div>
        <p class="small muted" data-throws-hint></p>
        <div class="throw-actions">
          <button type="button" class="btn secondary" data-act="mark">Marcar suelta aquí</button>
          <button type="button" class="btn secondary" data-act="replay" hidden>${icon("play")} Ver desde el armado</button>
          <button type="button" class="btn ghost" data-act="remove" hidden>Quitar</button>
        </div>
        <div class="detail" data-detail hidden></div>
      </div>
      <div class="field">
        <span class="eyebrow">Velocidad</span>
        <div class="segmented wide">${SPEEDS.map((s, i) => `<label><input type="radio" name="speed" value="${s.v}" ${i === 2 ? "checked" : ""}><span>${s.label}</span></label>`).join("")}</div>
      </div>
      <div class="banner" data-quality></div>
      <p class="small muted" data-saved></p>
    </section>
    </div>
    <div class="tab" data-tab="progreso" hidden></div>
  `;
  wire();
  preload();
}

// Carga MediaPipe apenas abres la pantalla, para que al elegir el video no haya que esperar.
async function preload() {
  try {
    pose ??= await import("./pose.js");
    landmarker ??= await pose.createPoseLandmarker();
  } catch (err) {
    console.error(err);
  }
}

// ---------- Analizar ----------

async function analyze(file) {
  const video = $("[data-video]");
  const box = $("[data-analysis]");
  const status = $("[data-status]");
  const progress = $("[data-progress]");
  const error = $("[data-error]");
  busy = true;
  cancelled = false;
  error.hidden = true;
  box.hidden = false;
  $("[data-player]").hidden = true;
  view.querySelectorAll("[data-pick]").forEach((b) => b.classList.add("disabled"));
  pause();
  const wake = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    status.textContent = "Preparando el detector de pose…";
    progress.removeAttribute("value"); // barra "indeterminada" mientras carga
    pose ??= await import("./pose.js");
    landmarker ??= await pose.createPoseLandmarker();

    status.textContent = "Abriendo el video…";
    await openVideo(video, file);
    if (video.duration > MAX_SECONDS) {
      throw new Error(`El video dura ${Math.round(video.duration)} s. Recórtalo a menos de ${MAX_SECONDS} s (en Fotos: Editar) y vuelve a intentarlo.`);
    }

    const started = performance.now();
    progress.value = 0;
    status.textContent = "Analizando tu cuerpo cuadro a cuadro… (no cierres la app)";
    const raw = await pose.analyzeVideo(video, landmarker, {
      sampleFps: SAMPLE_FPS,
      dedupe: true,
      onProgress: (p) => {
        if (cancelled) throw new Error("cancelado");
        progress.value = p;
        const elapsed = (performance.now() - started) / 1000;
        if (p > 0.05) {
          const left = Math.max(0, Math.round((elapsed / p) * (1 - p)));
          status.textContent = `Analizando… ${Math.round(p * 100)} % · faltan ~${left < 60 ? `${left} s` : `${Math.ceil(left / 60)} min`} (no cierres la app)`;
        }
      },
    });

    session = createSession({ raw, name: file.name.replace(/\.[^.]+$/, ""), hand: prefs().hand, video });
    // Fecha de grabación (para las estadísticas por semana), si el archivo la trae y es creíble.
    if (file.lastModified > Date.UTC(2015, 0) && file.lastModified <= Date.now()) session.recordedAt = file.lastModified;
    session.updatedAt = session.createdAt;
    findThrows();
    hasVideo = true;
    box.hidden = true;
    showPlayer();
    setSaved(saveSession(session));
    askToPersist();
  } catch (err) {
    box.hidden = true;
    if (err.message !== "cancelado") {
      console.error(err);
      error.textContent = err.message || "No pudimos analizar el video. Prueba con otro.";
      error.hidden = false;
    }
  } finally {
    busy = false;
    wake?.release().catch(() => {});
    view.querySelectorAll("[data-pick]").forEach((b) => b.classList.remove("disabled"));
  }
}

// loadedmetadata basta (duración y tamaño): cada cuadro se carga al buscarlo. El iPhone a veces no
// dispara loadeddata hasta que el video se reproduce.
function openVideo(video, file) {
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file);
  video.load();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("No se pudo abrir el video. Prueba recortarlo en Fotos (Editar) o grabarlo de nuevo.")), 20000);
    video.addEventListener("loadedmetadata", () => {
      clearTimeout(timer);
      if (!Number.isFinite(video.duration) || !video.duration) reject(new Error("No pudimos leer la duración del video. Recórtalo en Fotos (Editar) y vuelve a intentarlo."));
      else resolve();
    }, { once: true });
    video.addEventListener("error", () => (clearTimeout(timer), reject(new Error("Este video no se puede abrir aquí. Prueba recortarlo en Fotos (Editar)."))), { once: true });
  });
}

// ---------- Reproductor ----------

function showPlayer() {
  const player = $("[data-player]");
  const video = $("[data-video]");
  const stage = $("[data-stage]");
  player.hidden = false;
  video.hidden = !hasVideo;
  $("[data-novideo]").hidden = hasVideo;
  // El escenario toma la proporción del video y no pasa de 68 % del alto de la pantalla: así el
  // esqueleto (en coordenadas 0–1 del video) cae justo encima del cuerpo.
  stage.style.aspectRatio = `${session.w} / ${session.h}`;
  stage.style.maxWidth = `calc(68vh * ${session.w / session.h})`;
  $("[data-title]").textContent = session.name;
  $("[data-scrub]").max = String(session.duration);

  const share = detectedShare(session);
  const q = $("[data-quality]");
  q.classList.toggle("warn", share < 0.6);
  q.innerHTML = share < 0.6
    ? `${icon("alert")}<span>Solo vimos tu cuerpo en el ${Math.round(share * 100)} % de los cuadros. Graba con más luz, más lejos o de lado, con todo el cuerpo en el cuadro.</span>`
    : `${icon("check")}<span>Cuerpo detectado en el ${Math.round(share * 100)} % de los cuadros · ${session.frames.length} cuadros (~${session.fps} por segundo).</span>`;

  renderThrows();
  video.playbackRate = rate();
  player.scrollIntoView({ behavior: "smooth", block: "start" });
  requestAnimationFrame(redraw);
}

const rate = () => Number(view.querySelector("[name=speed]:checked").value);
const now = () => (hasVideo ? $("[data-video]").currentTime : clock.t);
const isPlaying = () => (hasVideo ? !$("[data-video]").paused : clock.playing);

function currentIndex() {
  return frameIndexAt(session.frames, now());
}

function redraw() {
  if (!session || !view.isConnected || !session.frames.length) return;
  const canvas = $("[data-canvas]");
  fitCanvas(canvas);
  const i = currentIndex();
  const near = throwNear(session, session.frames[i].t);
  const n = near ? session.throws.indexOf(near) + 1 : 0;
  const atRelease = !!near && frameIndexAt(session.frames, near.release) === i;
  if (showSkeleton) drawSkeleton(canvas, session, i, { hand: session.hand, release: atRelease });
  else canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  $("[data-scrub]").value = String(now());
  const where = atRelease ? ` · suelta del ${n}` : near ? ` · lanzamiento ${n}` : "";
  $("[data-readout]").textContent = `${secs(now())} s · cuadro ${i + 1} de ${session.frames.length}${where}`;

  // Lanzamiento actual: resaltado en la lista y sus acciones.
  view.querySelectorAll("[data-throw]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.throw === near?.id)));
  const mark = $('[data-act="mark"]');
  mark.hidden = atRelease;
  mark.textContent = near ? `Mover la suelta del ${n} aquí` : "Marcar suelta aquí";
  $('[data-act="replay"]').hidden = !near;
  const remove = $('[data-act="remove"]');
  remove.hidden = !near;
  remove.textContent = `Quitar el ${n}`;
  const key = near ? `${near.id}:${near.release}:${n}` : "";
  if (key !== shownDetail) {
    shownDetail = key;
    renderDetail(near, n);
  }
}

// Panel del lanzamiento actual: tus etiquetas y sus medidas.
function renderDetail(th, n) {
  const box = $("[data-detail]");
  box.hidden = !th;
  if (!th) return;
  box.dataset.id = th.id;
  const m = th.metrics ?? {};
  const rows = METRICS.map((d) => ({ d, v: d.value(m) })).filter((x) => x.v);
  const help = (d) => (typeof d.help === "function" ? d.help(m) : d.help);
  const prev = session.throws[n - 2];
  box.innerHTML = `
    <h3 class="detail-title">Lanzamiento ${n}${th.auto ? "" : " · suelta marcada a mano"}</h3>
    <div class="tags">
      ${TAGS.map((g) => `
        <div class="tag-group" role="group" aria-label="${g.label}">
          <span class="eyebrow">${g.label}</span>
          <div class="tag-row">${g.options.map((o) => `<button type="button" class="tag-chip" data-tag="${g.id}" data-v="${o.v}" ${o.tone ? `data-tone="${o.tone}"` : ""} aria-pressed="false">${o.label}</button>`).join("")}</div>
        </div>`).join("")}
      ${prev ? `<button type="button" class="btn ghost copy-tags" data-act="copy-tags">Igual que el ${n - 1} (tipo, curva, distancia y viento)</button>` : ""}
    </div>
    <div class="metrics">
    <span class="eyebrow">Medidas</span>
    ${rows.length
      ? `<dl>${rows.map(({ d, v }) => `<div><dt>${d.label}</dt><dd class="num">${v}</dd><p class="small muted">${help(d)}</p></div>`).join("")}</dl>`
      : `<p class="small muted">No vimos tu cuerpo en este lanzamiento: no hay medidas.</p>`}
    ${m.coverage != null && m.coverage < 0.7 ? `<p class="banner warn">${icon("alert")}<span>Solo vimos tu cuerpo en el ${Math.round(m.coverage * 100)} % de este lanzamiento: las medidas pueden fallar.</span></p>` : ""}
    <p class="small muted">Valores aproximados (una sola cámara): sirven para comparar tus lanzamientos entre sí y ver cómo cambias.</p>
    </div>`;
  paintTags(th);
}

// Marca las etiquetas puestas. El botón de copiar solo aparece mientras no hay ninguna (no pisa nada).
function paintTags(th) {
  const box = $("[data-detail]");
  box.querySelectorAll("[data-tag]").forEach((b) => b.setAttribute("aria-pressed", String(th.tags?.[b.dataset.tag] === b.dataset.v)));
  const copy = box.querySelector('[data-act="copy-tags"]');
  if (copy) copy.hidden = hasRepeatTags(th) || !hasRepeatTags(session.throws[session.throws.indexOf(th) - 1] ?? {});
}

// Busca los lanzamientos y los mide. Las medidas se recalculan cada vez que cambia una suelta.
// Si se vuelven a buscar (cambiaste la mano), cada uno conserva las etiquetas del que estaba cerca.
function findThrows() {
  const old = session.throws;
  session.throws = detectThrows(session);
  for (const th of session.throws) {
    const was = throwNear({ throws: old }, th.release);
    if (was?.tags) th.tags = { ...was.tags };
  }
  measureAll();
}

function measureAll() {
  for (const th of session.throws) th.metrics = measure(session, th);
  shownDetail = null;
}

// Lista de lanzamientos, marcas en la barra y ayuda. Se rearma cuando cambian.
function renderThrows() {
  const list = session.throws;
  $("[data-throws-title]").textContent = list.length ? `Lanzamientos · ${list.length}` : "Lanzamientos";
  $("[data-throws]").innerHTML = list
    .map((th, k) => {
      // Etiquetado: el tipo en corto en vez del segundo, y un punto del color del resultado.
      const type = option("type", th.tags?.type);
      const result = option("result", th.tags?.result);
      const said = [type?.label, result?.label].filter(Boolean).join(", ");
      return `<button type="button" class="throw-chip" data-throw="${th.id}" aria-label="Lanzamiento ${k + 1}, suelta a los ${secs(th.release)} s${said ? `, ${said}` : ""}">${k + 1}<span class="num">${type ? type.short : `${secs(th.release)} s`}</span>${result ? `<i class="dot" data-tone="${result.tone}"></i>` : ""}</button>`;
    })
    .join("");
  // Cada marca va donde queda el centro del botón de la barra (22 px de ancho) en ese momento.
  $("[data-marks]").innerHTML = list.map((th) => `<span style="left: calc(11px + (100% - 22px) * ${th.release / session.duration})"></span>`).join("");
  $("[data-throws-hint]").textContent = list.length
    ? "Toca uno para ir a su suelta. La suelta es estimada (cuando tu mano va más rápido): si no cae justo, ve al cuadro correcto y toca Mover la suelta aquí."
    : "No encontramos lanzamientos. Si hay alguno, ve al cuadro en que sueltas el disco y toca Marcar suelta aquí.";
  redraw();
}

function currentThrow() {
  return throwNear(session, session.frames[currentIndex()].t);
}

// Mientras se reproduce: un dibujo por cuadro del video (o por cuadro de pantalla si el navegador
// no avisa cada cuadro).
function loop() {
  const video = $("[data-video]");
  if (!video || video.paused) return;
  if (stopAt != null && video.currentTime >= stopAt) {
    video.pause();
    seek(stopAt);
    stopAt = null;
    return;
  }
  redraw();
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(loop);
  else requestAnimationFrame(loop);
}

function play() {
  if (now() >= session.duration - 0.05) seek(0);
  if (hasVideo) {
    const video = $("[data-video]");
    video.playbackRate = rate();
    video.play().then(loop).catch((err) => console.error(err));
  } else {
    clock.playing = true;
    clock.last = performance.now();
    requestAnimationFrame(tick);
  }
  setPlayIcon(true);
}

// Reloj sin video: avanza según la velocidad elegida y para al final (o donde diga stopAt).
function tick(ts) {
  if (!clock.playing || hasVideo) return;
  clock.t += ((ts - clock.last) / 1000) * rate();
  clock.last = ts;
  const end = stopAt ?? session.duration;
  if (clock.t >= end) {
    clock.t = end;
    clock.playing = false;
    stopAt = null;
    setPlayIcon(false);
  } else requestAnimationFrame(tick);
  redraw();
}

function pause() {
  stopAt = null;
  const video = $("[data-video]");
  if (video && !video.paused) video.pause();
  if (clock.playing) {
    clock.playing = false;
    redraw();
  }
  setPlayIcon(false);
}

function setPlayIcon(playing) {
  const b = $('[data-act="play"]');
  if (!b) return;
  b.innerHTML = icon(playing ? "pause" : "play");
  b.setAttribute("aria-label", playing ? "Pausar" : "Reproducir");
}

// Cuadro a cuadro: salta al cuadro analizado anterior o siguiente (el mismo que vio el detector).
function step(delta) {
  if (!session) return;
  pause();
  const i = Math.min(session.frames.length - 1, Math.max(0, currentIndex() + delta));
  seek(session.frames[i].t);
}

function seek(t) {
  const to = Math.min(session.duration, Math.max(0, t));
  if (hasVideo) $("[data-video]").currentTime = to;
  else {
    clock.t = to;
    clock.last = performance.now();
    redraw();
  }
}

// Ver un lanzamiento completo, a la velocidad elegida, y pausa. start–end es solo la parte rápida
// del brazo: medio segundo antes y 0,3 s después muestran también la preparación y el final.
function replay(th) {
  pause();
  seek(Math.max(0, th.start - 0.5));
  stopAt = Math.min(session.duration, th.end + 0.3);
  play();
}

// ---------- Guardar y abrir ----------

// Cada cambio (etiquetas, sueltas, mano) se guarda solo, medio segundo después del último.
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  const s = session;
  s.updatedAt = Date.now(); // al importar un respaldo gana la copia cambiada más tarde
  saveTimer = setTimeout(() => setSaved(saveSeries(s)), 500);
}

function setSaved(promise) {
  const el = $("[data-saved]");
  promise
    .then(() => {
      el.classList.remove("error-text");
      el.textContent = "Guardada en este celular: esqueleto, lanzamientos, medidas y etiquetas (el video no).";
    })
    .catch((err) => {
      console.error(err);
      el.classList.add("error-text");
      el.textContent = `No se pudo guardar: ${err?.message ?? "error del celular"}. Libera espacio o exporta tus sesiones.`;
    });
}

// Abre una sesión guardada (desde Progreso): sin video, en la suelta del primer lanzamiento.
async function openSaved(id) {
  pause();
  const s = await loadSession(id);
  if (!s) return;
  session = s;
  hasVideo = false;
  const video = $("[data-video]");
  if (video.src) URL.revokeObjectURL(video.src);
  video.removeAttribute("src");
  video.load();
  clock.t = s.throws[0]?.release ?? 0;
  shownDetail = null;
  const radio = view.querySelector(`[name=hand][value="${s.hand}"]`);
  if (radio) radio.checked = true;
  $("[data-error]").hidden = true;
  // pushState no dispara hashchange: así showTab no sube la página antes de mostrar el reproductor.
  history.pushState(null, "", "#lanzar");
  showTab({ scroll: false });
  showPlayer();
  setSaved(Promise.resolve());
}

// El mismo video de una sesión guardada, para verlo debajo del esqueleto (no se vuelve a analizar).
async function attachVideo(file) {
  const video = $("[data-video]");
  const note = $("[data-novideo] span");
  try {
    await openVideo(video, file);
    if (Math.abs(video.duration - session.duration) > 0.3) {
      throw new Error(`Ese video dura ${secs(video.duration)} s y esta sesión ${secs(session.duration)} s: parece otro.`);
    }
    const t = clock.t;
    hasVideo = true;
    showPlayer();
    seek(t);
  } catch (err) {
    video.removeAttribute("src");
    note.insertAdjacentHTML("beforeend", `<span class="error-text"> ${err.message}</span>`);
  }
}

// Si desde Progreso se borra la sesión abierta (o la reemplaza un respaldo), se cierra.
function closeIfGone(id) {
  if (session?.id !== id) return;
  pause();
  session = null;
  $("[data-player]").hidden = true;
}

// ---------- Pestañas ----------

function showTab({ scroll = true } = {}) {
  const tab = location.hash === "#progreso" ? "progreso" : "lanzar";
  view.querySelectorAll("[data-tab]").forEach((el) => (el.hidden = el.dataset.tab !== tab));
  document.querySelectorAll(".tabbar a").forEach((a) => a.setAttribute("aria-current", a.getAttribute("href") === `#${tab}` ? "page" : "false"));
  if (tab === "progreso") {
    pause();
    renderProgress(view.querySelector('[data-tab="progreso"]'), { onOpen: openSaved, onGone: closeIfGone });
  } else if (session) requestAnimationFrame(redraw);
  if (scroll) window.scrollTo(0, 0);
}
window.addEventListener("hashchange", () => showTab());
window.addEventListener("popstate", () => showTab());

// ---------- Eventos ----------

function wire() {
  view.querySelectorAll("[name=hand]").forEach((r) => r.addEventListener("change", () => {
    // Con otra mano se buscan de nuevo los lanzamientos: avisa si hay trabajo tuyo que se puede perder.
    const yours = session?.throws.some((th) => !th.auto || Object.keys(th.tags ?? {}).length);
    if (yours && !confirm("Con la otra mano se vuelven a buscar los lanzamientos: se pierden las sueltas que corregiste y las etiquetas de los que ya no aparezcan. ¿Cambiar?")) {
      view.querySelector(`[name=hand][value="${session.hand}"]`).checked = true;
      return;
    }
    savePrefs({ hand: r.value });
    if (session) {
      // Otro brazo: se buscan de nuevo los lanzamientos (las correcciones a mano se pierden).
      session.hand = r.value;
      findThrows();
      renderThrows();
      persist();
    }
  }));
  view.querySelectorAll("[data-file]").forEach((input) => input.addEventListener("change", () => {
    const file = input.files[0];
    input.value = ""; // permite elegir el mismo video otra vez
    if (file && !busy) analyze(file);
  }));
  $('[data-act="cancel"]').addEventListener("click", () => (cancelled = true));

  const video = $("[data-video]");
  video.addEventListener("seeked", redraw);
  video.addEventListener("pause", () => (setPlayIcon(false), redraw()));
  video.addEventListener("ended", () => setPlayIcon(false));
  $('[data-act="play"]').addEventListener("click", () => (isPlaying() ? pause() : play()));
  $('[data-act="prev"]').addEventListener("click", () => step(-1));
  $('[data-act="next"]').addEventListener("click", () => step(1));
  $("[data-scrub]").addEventListener("input", (e) => {
    pause();
    seek(Number(e.target.value));
  });
  view.querySelectorAll("[name=speed]").forEach((r) => r.addEventListener("change", () => (video.playbackRate = rate())));
  $("[data-attach]").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) attachVideo(file);
  });
  $('[data-act="skeleton"]').addEventListener("click", (e) => {
    showSkeleton = !showSkeleton;
    e.currentTarget.setAttribute("aria-pressed", String(showSkeleton));
    redraw();
  });
  $("[data-throws]").addEventListener("click", (e) => {
    const th = session.throws.find((x) => x.id === e.target.closest("[data-throw]")?.dataset.throw);
    if (!th) return;
    pause();
    seek(th.release);
  });
  $('[data-act="mark"]').addEventListener("click", () => {
    pause();
    const th = markRelease(session, currentIndex());
    measureAll();
    renderThrows();
    seek(th.release);
    persist();
  });
  $('[data-act="remove"]').addEventListener("click", () => {
    const th = currentThrow();
    if (!th) return;
    removeThrow(session, th.id);
    renderThrows();
    persist();
  });
  // Etiquetas: tocar pone (o quita, si ya estaba); "Igual que el anterior" copia las que se repiten.
  $("[data-detail]").addEventListener("click", (e) => {
    const th = session.throws.find((x) => x.id === e.currentTarget.dataset.id);
    if (!th) return;
    const tag = e.target.closest("[data-tag]");
    if (tag) setTag(th, tag.dataset.tag, tag.dataset.v);
    else if (e.target.closest('[data-act="copy-tags"]')) copyTags(session.throws[session.throws.indexOf(th) - 1], th);
    else return;
    paintTags(th);
    renderThrows();
    persist();
  });
  $('[data-act="replay"]').addEventListener("click", () => {
    const th = currentThrow();
    if (th) replay(th);
  });
  window.addEventListener("resize", () => session && redraw());
}

// Teclado (en la computadora): flechas = cuadro a cuadro, espacio = reproducir/pausar.
document.addEventListener("keydown", (e) => {
  if (!session || busy || e.target.closest("input[type=range]")) return;
  if (e.key === "ArrowLeft") step(-1);
  else if (e.key === "ArrowRight") step(1);
  else if (e.key === " ") {
    e.preventDefault();
    isPlaying() ? pause() : play();
  } else return;
});

// Service worker solo publicado: en la Mac cada cambio se ve al instante.
const isDev = ["localhost", "127.0.0.1"].includes(location.hostname);
if ("serviceWorker" in navigator && !isDev) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !reloaded) {
      reloaded = true;
      location.reload();
    }
  });
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

render();
document.querySelector(".tabbar").innerHTML = `
  <a href="#lanzar">${icon("camera")}Lanzar</a>
  <a href="#progreso">${icon("chart")}Progreso</a>`;
showTab();
