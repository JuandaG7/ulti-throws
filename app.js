// Ulti Throws. Fase 1, paso 1: grabar o subir un video, detectar la pose cuadro a
// cuadro y verla encima del video, en cámara lenta y avanzando cuadro por cuadro.
// Lo que sigue (no ahora): detectar cada lanzamiento, medirlo, etiquetarlo y guardarlo (IndexedDB).
import { icon } from "./icons.js";
import { prefs, savePrefs } from "./store.js";
import { createSession, detectedShare, frameIndexAt } from "./session.js";
import { drawSkeleton, fitCanvas } from "./skeleton.js";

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

// ---------- Pantalla ----------

function render() {
  const { hand } = prefs();
  view.innerHTML = `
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
      <div class="stage" data-stage>
        <video playsinline muted preload="auto" data-video></video>
        <canvas data-canvas></canvas>
      </div>
      <div class="transport">
        <button type="button" class="icon-btn" data-act="prev" aria-label="Cuadro anterior">${icon("stepBack")}</button>
        <button type="button" class="play-btn" data-act="play" aria-label="Reproducir">${icon("play")}</button>
        <button type="button" class="icon-btn" data-act="next" aria-label="Cuadro siguiente">${icon("stepFwd")}</button>
      </div>
      <input type="range" min="0" max="1" step="0.001" value="0" aria-label="Posición del video" data-scrub>
      <p class="small muted readout num" data-readout></p>
      <div class="field">
        <span class="eyebrow">Velocidad</span>
        <div class="segmented wide">${SPEEDS.map((s, i) => `<label><input type="radio" name="speed" value="${s.v}" ${i === 2 ? "checked" : ""}><span>${s.label}</span></label>`).join("")}</div>
      </div>
      <div class="banner" data-quality></div>
      <p class="muted small">El video no se guarda: si cierras la app hay que volver a cargarlo. Guardar tus lanzamientos llega en el siguiente paso.</p>
    </section>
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
    box.hidden = true;
    showPlayer();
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

  video.playbackRate = Number(view.querySelector("[name=speed]:checked").value);
  player.scrollIntoView({ behavior: "smooth", block: "start" });
  requestAnimationFrame(redraw);
}

function currentIndex() {
  return frameIndexAt(session.frames, $("[data-video]").currentTime);
}

function redraw() {
  if (!session || !view.isConnected) return;
  const video = $("[data-video]");
  const canvas = $("[data-canvas]");
  fitCanvas(canvas);
  const i = currentIndex();
  if (showSkeleton) drawSkeleton(canvas, session, i, { hand: session.hand });
  else canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  $("[data-scrub]").value = String(video.currentTime);
  $("[data-readout]").textContent = `${video.currentTime.toFixed(2).replace(".", ",")} s · cuadro ${i + 1} de ${session.frames.length}`;
}

// Mientras se reproduce: un dibujo por cuadro del video (o por cuadro de pantalla si el navegador
// no avisa cada cuadro).
function loop() {
  const video = $("[data-video]");
  if (!video || video.paused) return;
  redraw();
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(loop);
  else requestAnimationFrame(loop);
}

function play() {
  const video = $("[data-video]");
  if (video.ended || video.currentTime >= session.duration - 0.05) video.currentTime = 0;
  video.playbackRate = Number(view.querySelector("[name=speed]:checked").value);
  video.play().then(loop).catch((err) => console.error(err));
  setPlayIcon(true);
}

function pause() {
  const video = $("[data-video]");
  if (video && !video.paused) video.pause();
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
  const video = $("[data-video]");
  video.currentTime = Math.min(session.duration, Math.max(0, t));
}

// ---------- Eventos ----------

function wire() {
  view.querySelectorAll("[name=hand]").forEach((r) => r.addEventListener("change", () => {
    savePrefs({ hand: r.value });
    if (session) {
      session.hand = r.value;
      redraw();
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
  $('[data-act="play"]').addEventListener("click", () => (video.paused ? play() : pause()));
  $('[data-act="prev"]').addEventListener("click", () => step(-1));
  $('[data-act="next"]').addEventListener("click", () => step(1));
  $("[data-scrub]").addEventListener("input", (e) => {
    pause();
    seek(Number(e.target.value));
  });
  view.querySelectorAll("[name=speed]").forEach((r) => r.addEventListener("change", () => (video.playbackRate = Number(r.value))));
  $('[data-act="skeleton"]').addEventListener("click", (e) => {
    showSkeleton = !showSkeleton;
    e.currentTarget.setAttribute("aria-pressed", String(showSkeleton));
    redraw();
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
    $("[data-video]").paused ? play() : pause();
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
