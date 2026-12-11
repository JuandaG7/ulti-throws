// Dibujo del esqueleto encima del video. Solo dibuja: las métricas se calculan aparte.
import { point2D } from "./session.js";

// Huesos de MediaPipe Pose (índices de los 33 puntos): brazos, tronco, piernas y pies.
export const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30],
];
const ARM = { R: [12, 14, 16], L: [11, 13, 15] };

const COLORS = {
  bone: "rgba(233, 223, 198, 0.92)", // marfil de la marca
  arm: "#f2c46d", // brazo que lanza, en ámbar para seguirlo
  joint: "#06140f",
};

// Promedio con el cuadro anterior y el siguiente: el esqueleto no tiembla al dibujarlo.
const smoothCache = new WeakMap();
function smoothed(frames) {
  if (!smoothCache.has(frames)) {
    smoothCache.set(frames, frames.map((f, i) => {
      if (!f.p) return f;
      const win = [frames[i - 1]?.p, f.p, frames[i + 1]?.p].filter(Boolean);
      return { ...f, p: f.p.map((_, j) => win.reduce((s, q) => s + q[j], 0) / win.length) };
    }));
  }
  return smoothCache.get(frames);
}

// Ajusta el canvas a su tamaño en pantalla (nítido en pantallas retina).
export function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

// Dibuja el cuadro `index` de la sesión. El canvas cubre exactamente el video (misma proporción).
// release: en el cuadro de la suelta, un anillo marca la mano que lanza.
export function drawSkeleton(canvas, session, index, { hand = "R", release = false } = {}) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const f = smoothed(session.frames)[index];
  if (!f?.p) return false;

  const dpr = window.devicePixelRatio || 1;
  const pt = (i) => {
    const p = point2D(f, i);
    return { x: p.x * W, y: p.y * H };
  };
  const arm = ARM[hand] ?? ARM.R;
  ctx.lineCap = "round";
  for (const [a, b] of BONES) {
    const isArm = arm.includes(a) && arm.includes(b);
    ctx.strokeStyle = isArm ? COLORS.arm : COLORS.bone;
    ctx.lineWidth = (isArm ? 4.5 : 3) * dpr;
    const p = pt(a);
    const q = pt(b);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  // Articulaciones: puntos con borde oscuro para que se lean sobre cualquier fondo.
  for (const i of new Set(BONES.flat())) {
    const p = pt(i);
    ctx.beginPath();
    ctx.arc(p.x, p.y, (arm.includes(i) ? 4.5 : 3.5) * dpr, 0, Math.PI * 2);
    ctx.fillStyle = arm.includes(i) ? COLORS.arm : COLORS.bone;
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = COLORS.joint;
    ctx.stroke();
  }
  // Cabeza: círculo en la nariz, del tamaño de la distancia al cuello.
  const nose = pt(0);
  const neck = { x: (pt(11).x + pt(12).x) / 2, y: (pt(11).y + pt(12).y) / 2 };
  const r = Math.max(6 * dpr, Math.hypot(nose.x - neck.x, nose.y - neck.y) * 0.4);
  ctx.beginPath();
  ctx.arc(nose.x, nose.y, r, 0, Math.PI * 2);
  ctx.lineWidth = 3 * dpr;
  ctx.strokeStyle = COLORS.bone;
  ctx.stroke();
  if (release) {
    const w = pt(arm[2]);
    ctx.beginPath();
    ctx.arc(w.x, w.y, 16 * dpr, 0, Math.PI * 2);
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = COLORS.arm;
    ctx.stroke();
  }
  return true;
}
