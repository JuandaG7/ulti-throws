# Ulti Throws

App web para analizar tus lanzamientos de ultimate con video, en el celular. Es una app
independiente: complementa a Ulti Coach (la parte física), pero no comparten datos ni enlaces.
Todo corre en el navegador:
el video nunca sale de tu celular y tampoco se guarda (solo el esqueleto).

## Correrla en la Mac

```bash
python3 -m http.server 5299 --directory "ulti throws"
```

Luego abre http://localhost:5299. Desde el iPhone (mismo Wi-Fi): `http://<IP de la Mac>:5299`.

## Cómo grabar

- Cámara **de lado**, a la altura de la cadera, apoyada y quieta.
- Cuerpo entero en el cuadro, de pies a cabeza, con margen.
- Una serie de ~5 lanzamientos seguidos, en menos de 90 s.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html`, `style.css` | Estructura y diseño (mismo lenguaje visual que Ulti Coach) |
| `app.js` | Pestaña Lanzar: grabar o subir el video, analizarlo y el reproductor (también sin video, para sesiones guardadas) |
| `pose.js` | Detección de pose con MediaPipe, cuadro a cuadro, en el navegador |
| `session.js` | La sesión (una serie de lanzamientos): solo el esqueleto, nunca el video |
| `skeleton.js` | Dibujo del esqueleto (el brazo que lanza, en ámbar; anillo en la suelta) |
| `throws.js` | Encuentra cada lanzamiento y su suelta (la mano a su máxima velocidad). Umbrales en `DETECT`: estimados, se ajustan con videos reales |
| `metrics.js` | Las medidas de cada lanzamiento (altura de la suelta, base, pivote, rodillas, hombros vs. cadera, remate) |
| `tags.js` | Tus etiquetas de cada lanzamiento: tipo, curva (IO/OI), distancia, viento y resultado |
| `db.js` | Guarda las sesiones en el celular (IndexedDB), con el esqueleto comprimido |
| `stats.js`, `progress.js` | Pestaña Progreso: estadísticas por tipo y por semana, medidas promedio y tus sesiones |
| `backup.js` | Respaldo: exportar e importar todas tus sesiones en un archivo JSON (sin video) |
| `store.js` | Datos en el celular, con nombre propio (`ulti-throws:v1`) |
| `icons.js`, `icons/` | Íconos |
| `sw.js`, `manifest.json` | Instalarla en el iPhone y usarla sin internet |

## Pruebas

Abre http://localhost:5299/tests/ con la app corriendo en la Mac.

## Datos

El sitio `juandag7.github.io` también guarda los datos de Ulti Coach. Para que nunca se mezclen,
Ulti Throws usa solo nombres propios: `ulti-throws:v1` (localStorage), `ulti-throws` (IndexedDB)
y cachés `ulti-throws-…`.

## Al publicar cambios

1. `python3 tools/check-sw.py`: revisa que `sw.js` incluya todos los archivos.
2. Sube `CACHE` en `sw.js` (`ulti-throws-v2`, `v3`…): el iPhone toma la versión nueva al abrir.
