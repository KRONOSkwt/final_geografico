# Defense video script (< 10 minutes)

Covers the four steps required by `docs/05` §7.2. The video file itself is out of scope; this is the recording script and rehearsal checklist.

## Pre-flight checklist

- `pnpm demo` finished and `/api/ready` returns `tier: "demo"`, `analytical_ready: false`.
- PostGIS has 18 places in 5 categories and at least one saved scenario (`GET /api/categories` twice returns the same counts).
- Browser at 1920×1080, zoom 100%, hard refresh (`Ctrl+F5`) so the served bundle is current.
- Sound on (the HUD shows `Sound: on`); do one click to unlock the Web Audio context.
- Cursor highlight enabled; terminal and browser tabs closed.
- If a headset is unavailable, say it explicitly and use the desktop orbit/street modes; WebXR is optional hardware.

## Scene plan (target 9:00)

### 0. 0:00–0:45 — Opening
Spoken: "Ojo del Valle es un analizador SIG de cuencas visuales para Tarija. La Modalidad A combina un mapa 2D y un complemento 3D/WebVR que leen la misma base PostGIS. No usa tiles remotos: funciona offline."

Show: the permanent 2D / 3D toggle and the header.

### 1. 0:45–2:30 — Real location
- Open **2D Map**. Keep the scale bar and the live Lat/Lon readout visible.
- Search `Plaza Luis de Fuentes`, open its card, read the coordinates and elevation.
- Repeat with `Hospital San Juan de Dios`.
- Spoken: "Las coordenadas coinciden con Tarija; el mapa base y los vectores son locales."

### 2. 2:30–4:00 — Categories and card
- Show the five categories with their counters.
- Uncheck everything except `salud` and `transporte`; show the list shrinking.
- Turn categories back on; use the search box.
- Open a card and read: name, category badge, coordinates, elevation, description, useful data and **Coverage** (`Covered by N tower(s)` or `Blind zone`).
- Spoken: "La ficha y el estado de cobertura salen de PostGIS y del cálculo actual de viewshed."

### 3. 4:00–5:30 — Persistence (live database proof)
- Click **Edit** on a test place, change its description, **Save**.
- Reload with **F5**; open the same place and show the new description.
- Spoken: "El cambio quedó en PostGIS: `PUT /api/places/:id`, no en memoria."

### 4. 5:30–8:30 — 3D/WebVR + viewshed
- Switch to **3D / VR**.
- Point out the floating place markers and the pulsing ring on the selected one; select a place and let the confirmation tone sound.
- Add 2–3 towers: click the terrain (or type Lat/Lon). Keep the 1.5 km radius, 30 m mast, 2 m receiver.
- Show the coverage overlay and the metrics HUD; toggle population.
- Use **Explore in VR** and **Teleport here (1:1)** to inspect a place at street level, then switch to **Tower top**.
- If a headset is connected, enter WebXR, exit, and re-enter without reloading.
- Spoken: "El viewshed considera relieve y edificios; el receptor está a 2 m y el mástil a 30 m."

### 5. 8:30–9:00 — Close
- Spoken: "La generación es tier demo: `analytical_ready: false` porque falta calificación independiente del terreno. El sistema no finge precisión analítica; la brecha está documentada."

## Contingencies

- API down: run `pnpm demo` again and wait for `/api/ready`.
- No sound: click once inside the page, then toggle `Sound: on`.
- WebXR unsupported: keep the desktop 3D scene and state that a headset is optional.
- Place edit fails: show the visible error and the API log; do not claim success.
