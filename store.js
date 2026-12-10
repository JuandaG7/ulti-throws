// Datos de Ulti Throws en este dispositivo. Todo con nombre propio ("ulti-throws"): el sitio
// juandag7.github.io guarda también los de Ulti Coach ("ulti-coach:v1") y otras apps, y no se tocan.
// - localStorage "ulti-throws:v1": preferencias chicas (mano con la que lanzas).
// - IndexedDB "ulti-throws" (paso siguiente): sesiones de video analizadas y lanzamientos etiquetados.
const KEY = "ulti-throws:v1";

function load() {
  try {
    return { version: 1, prefs: {}, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { version: 1, prefs: {} };
  }
}

let state = load();

export function prefs() {
  return { hand: "R", ...state.prefs };
}

export function savePrefs(patch) {
  state = { ...state, prefs: { ...state.prefs, ...patch } };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Modo privado o sin espacio: la preferencia vale mientras la página esté abierta.
  }
}

// Identificador único. crypto.randomUUID solo existe en https: en la Mac por Wi-Fi (http) usamos otro.
export function uid() {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
