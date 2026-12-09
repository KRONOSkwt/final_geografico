# Ojo del Valle

**Integrantes del equipo:** Sebastian Garron Vaca y Daniel Cortez Huet.

**Modalidad elegida:** Modalidad A — Web con complemento VR (misma fuente de datos PostGIS).

---

## 1. Introducción

Analizador SIG territorial de **cuencas visuales (*viewshed*) y cobertura** para Tarija (Bolivia). Dado un conjunto de torres de radio (hasta cinco), el sistema calcula qué celdas del terreno son visibles desde cada torre considerando el relieve y los edificios reales, y deriva métricas de cobertura sobre el área, los edificios y la población del INE. Todo se presenta como **mapa 2D** y **escena WebVR navegable**, de modo que la pregunta de planificación de cobertura ("¿a dónde llego si pongo la antena acá y dónde quedan zonas ciegas?") se responde visualmente y con números.

La plataforma requerida es un navegador con WebGL/WebXR en PC o laptop. **No se requiere hardware externo**: el visor WebXR y el mando USB son opcionales. Funciona 100 % offline en ejecución (sin tiles remotos ni CDNs).

### Qué hace el sistema

- **Mapa 2D (Leaflet)**: overlay cartográfico local, vías, hidrografía, población y marcadores de lugares por categoría.
- **Escena 3D / WebVR (React Three Fiber + @react-three/xr)**: terreno con relieve del DEM, malla urbana fusionada (BUI1) en un solo *draw call*, textura del mapa base y capa de cobertura.
- **Motor de viewshed (Go)**: oráculo de línea de vista del PRD §4.2 con curvatura terrestre, reducción multi-torre 0–5 y métricas desde IDX1.
- **Perfil A→B**: corte del enlace (DEM, DSM, rayo), distancia, primer bloqueo y despeje mínimo.
- **Lugares**: catálogo en PostGIS con fichas, búsqueda, filtros por categoría y alta/edición.
- **Escenarios**: guardar, recuperar, borrar y comparar estados de torres con sus métricas.
- **Cámaras**: orbital (maqueta), primera persona a nivel de calle (con colisiones y reglas de pendiente) y cima de torre. La cámara orbital está acotada para no mirar el mapa desde abajo.
- **Edición de torres (hasta 5)**: altura de mástil, radio de cobertura y altura de receptor *Rx*; la torre activa se mueve **haciendo click en el mapa 2D o en el terreno 3D**, o escribiendo **Lat/Lon** exactas. Radio por defecto **1,5 km**.

---

## 2. Estructura del repositorio

```text
.
├─ apps/
│  ├─ api/                    # Backend Go (chi + pgx): motor viewshed, VSH1, API REST, sirve la SPA
│  │  ├─ cmd/server/          # Punto de entrada de la API
│  │  ├─ cmd/bench/           # Benchmark de replay + validación contra el oráculo
│  │  └─ internal/            # grid, geodesy, generation, viewshed, metrics, vsh1, store, httpapi
│  └─ web/                    # Cliente React 19 + R3F + Zustand + Tailwind 4 + Leaflet (Vite)
├─ etl/                       # Pipeline offline en Python (rasterio, geopandas, pyproj…)
│  ├─ src/                    # Etapas 01–05, utilidades y scripts de calificación/semilla
│  └─ tests/                  # Suite de tests del ETL
├─ infra/
│  ├─ docker-compose.yml      # PostGIS 17-3.7-alpine
│  ├─ init.sql                # Esquema canónico
│  ├─ seed_places.sql         # Semilla idempotente de lugares (generada)
│  └─ seed_places_evidence.json
├─ scripts/
│  ├─ demo.ps1                # Punto de entrada único idempotente del paquete
│  ├─ export-db.ps1           # Volcado lógico de lugares y escenarios para otra CPU
│  └─ import-db.ps1           # Restauración protegida de ese volcado
├─ data/                      # NO versionado (ver tutorial): data/raw y data/processed
├─ docs/                      # Documentación oficial del proyecto (no versionada por pedido del dueño)
└─ odd/tasks/                 # Registros de trabajo por fase
```

---

## 3. Arquitectura en una frase

`ETL offline (Python)` ingesta y valida las fuentes geográficas y publica binarios y PostGIS → `Motor Go` carga esa generación, calcula viewshed/perfil y expone VSH1 por HTTP → `Cliente web` dibuja la misma generación en 2D y VR y solo acepta la respuesta de su solicitud vigente.

---

## 4. API (resumen)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | Proceso, `db_connected`, `dsm_loaded` |
| GET | `/api/ready` | 200 si la generación validada coincide con PostGIS |
| GET | `/api/bootstrap` | `dataset_id`, `spatial_config`, `scenarios[]` |
| GET | `/api/assets/:name` | Activos públicos de la generación |
| POST | `/api/viewshed/compute` | 0–5 torres → **VSH1** (0x07) |
| POST | `/api/profile` | Perfil A→B con muestras gráficas |
| GET | `/api/buildings/:id` | Edificio + celdas IDX1 |
| GET/POST/DELETE | `/api/scenarios[...]` | Escenarios con métricas |
| GET/POST/PUT/DELETE | `/api/places[...]`, `/api/categories` | Catálogo de lugares |

Formato **VSH1**: `"VSH1"` (4 B) + longitud JSON (uint32 LE) + métricas JSON UTF-8 + máscara de 921 600 B (0–5). **BUI1**: cabecera de 16 B + posiciones/normales/UV float32 + índices uint32. **IDX1**: edificios y grupos poblacionales por celdas.

---

## 5. Calificación de datos: estado demo vs analítico

Esto es deliberadamente honesto:

- La generación actual es **tier `demo`**: el DEM está validado estructuralmente y contra referencias reales (puntos OSM y elevación publicada del aeródromo), con veredicto de plausibilidad demo.
- **NO** hay calificación analítica: faltan muestras independientes de terreno/edificios/laderas (ICESat-2 o GNSS de campo). Por eso `dem_qualification.json` mantiene `qualified: false` y `analytical_ready: false` en el manifiesto. El validador analítico estricto sigue rechazando la generación demo (a propósito).

## 6. Limitaciones conocidas

- El mapa base es **cartografía renderizada offline** (hillshade + hipsometría + vectores), no ortofoto satelital.
- Alturas de edificios: 27 con dato de origen y 645 estimadas por área (política documentada).
- WebXR real requiere visor o emulador; el navegador de escritorio no lo emula solo.
- Presupuesto de rendimiento: el caso de estrés de 8 km (1 torre ≤150 ms, 5 torres ≤400 ms) se mide en el equipo objetivo; en esta laptop de desarrollo el motor exacto queda ~10–30 % por encima (ver el tutorial), mientras que el radio real de la demo (1,5 km) queda holgado. No se adoptó la aproximación para cerrar la brecha sin aprobación.
- Entorno local: Node v24 en vez del pin 22.14.0 (no bloqueante), Go 1.27 local con toolchain declarado 1.26.
- Windows PowerShell muestra los `NOTICE` de `psql` y avisos de git en stderr como texto rojo; son inofensivos.

## 7. Créditos y atribución

- Terreno: **FABDEM V1.2**, Hawker et al., Universidad de Bristol (CC BY-NC-SA 4.0, uso no comercial).
- Vectores: **© colaboradores de OpenStreetMap** (ODbL 1.0).
- Población: **Instituto Nacional de Estadística de Bolivia (INE)**, Censo de Población y Vivienda 2024; cálculos derivados identificados como tales.

---

## 8. Tutorial: stack, datos y entorno

### 8.1 Stack tecnológico

| Capa | Tecnología | Versión | Rol |
|---|---|---|---|
| API | **Go** | `go 1.25.0` + `toolchain go1.26.0` | Motor de viewshed, perfil, métricas, VSH1 y servidor HTTP |
| API | chi + pgx | chi v5.5.0 · pgx v5.9.1 | Router HTTP y acceso a PostgreSQL |
| Web | **React** + TypeScript | React 19.2.3 · TS 5.7.3 | Cliente de la interfaz |
| Web | Vite + Tailwind | Vite 6.4.1 · Tailwind 4.1.18 | Build y estilos |
| Web | Zustand | 5.0.8 | Estado compartido de la aplicación |
| Web | Leaflet | 1.9.4 | Mapa 2D offline |
| Web | three + React Three Fiber + @react-three/xr + drei | three 0.186.0 · R3F 9.8.2 · XR 6.6.32 · drei 10.7.7 | Escena 3D y WebVR |
| Web | suncalc | 1.9.0 | Luz solar de Tarija por hora |
| Web | Vitest | 3.2.6 | Tests del cliente |
| ETL | **Python** | `>=3.12,<3.14` (gestionado con `uv`) | Pipeline offline de datos |
| ETL | rasterio · geopandas · pyproj · shapely · numpy · pillow · psycopg · duckdb · overturemaps · mapbox-earcut | ver `etl/pyproject.toml` / `uv.lock` | Ingesta, reproyección, DSM, malla y carga |
| Datos | **PostGIS** | imagen `postgis/postgis:17-3.7-alpine` (PostgreSQL 17 + PostGIS 3.7) | Catálogo, escenarios y estado del dataset |
| Runtime | **Node.js** + pnpm | Node 22.14.0 (`.nvmrc`) · pnpm 10.12.1 | Toolchain del cliente web |
| Contenedores | Docker + Docker Compose | — | PostGIS local |

Coordenadas del proyecto: **EPSG:32720** (UTM 20S) para los datos, WGS84 para la interfaz, datum vertical **EGM2008 (EPSG:3855)**.

### 8.2 De dónde sale la información (bases de información)

Todas las fuentes crudas se conservan en `data/raw/`. **`data/` no está versionado** (`.gitignore`): hay que restaurarlo en cada máquina.

| Fuente | Qué aporta | Procedencia / cómo obtenerla | Licencia | Archivo local |
|---|---|---|---|---|
| **FABDEM V1.2** (Universidad de Bristol) | DEM de terreno desnudo, tile `S22W065` (EPSG:4326, 3600×3600, ~30 m), datum vertical EGM2008 | STAC de FABDEM; el metadato guardado registra `href` de descarga: `https://huggingface.co/buckets/links-ads/fabdem/resolve/tiles/S30W070-S20W060_FABDEM_V1-2/S22W065_FABDEM_V1-2.tif` | **CC BY-NC-SA 4.0** (no comercial) | `data/raw/fabdem_tarija.tif`, `fabdem_license.txt`, `fabdem_stac_metadata.json` |
| **OpenStreetMap** | Edificios, vías, hidrografía, POIs, pistas de lugares | Extracto Bolivia (`bolivia-latest.osm.pbf`) + Overpass API para las capas (`etl/src/fetch_osm_raw.py`) | **ODbL 1.0** (atribución a colaboradores de OSM) | `data/raw/osm_*.json`, `bolivia-latest.osm.pbf`, `seed_evidence/` |
| **INE Bolivia** (Censo 2024, grilla nivel 7) | Población por celda (`tot_poblacion_total`) | WFS: `https://gsn.ine.gob.bo/geoserver/wfs` con `typeNames=CENSO_2024_E:Grilla Geoestadística Multiescalar - Población Censada 2024 (Nivel 7)`, bbox `-64.795,-21.593,-64.669,-21.475,CRS:84` | Atribución al INE; los cálculos derivados deben identificarse (sin licencia abierta estándar establecida) | `data/raw/ine_cpv2024_population_level7.geojson` + `.source.json` |
| Límites administrativos | Recorte Bolivia/Tarija | GeoJSON conservados en `data/raw/` | — | `bol_admin_boundaries.geojson.zip`, `tarija_admin3.geojson` |

Los metadatos completos de cada fuente (URL, parámetros, fecha de descarga, conteos) quedan junto al archivo en `data/raw/*.source.json` / `*.stac_metadata.json`.

Dónde ponerla:

```text
data/raw/                 # fuentes crudas descargadas (ver tabla de arriba)
data/processed/           # salida del ETL que consume la API (generada, no manual)
```

`data/processed/` se regenera con el ETL (8.3); no se edita a mano.

### 8.3 Cómo regenerar los datos (ETL)

Requisitos: Python ≥ 3.12 con `rasterio`, `pyproj`, `geopandas`, `shapely`, `numpy`, `pillow`, `psycopg` (entorno gestionado con `uv`). Desde la raíz:

```powershell
python etl/src/01_fetch_dem.py           # DEM calificado + dem.bin + spatial_config.json
python etl/src/02_fetch_vectors.py       # edificios recortados + vías/hidrografía/población
python etl/src/03_build_dsm.py           # dsm.bin + metrics_index.bin (IDX1) + población
python etl/src/04_export_mesh.py         # buildings_mesh.bin (BUI1) + building_triangle_ids.bin
python etl/src/05_load_postgis.py        # carga PostGIS + dataset_manifest.json
python etl/src/build_seed_places.py      # infra/seed_places.sql + evidencia de semilla
```

Scripts auxiliares de calificación/paquete: `10_demo_qualification.py`, `11_build_dem_demo.py`, `12_osm_buildings_geojson.py`, `13_build_basemaps.py`, `14_write_demo_qualification.py`, `validate_all.py`.

Tests del ETL:

```powershell
python -m unittest discover -s etl/tests -v
```

### 8.4 Cómo levantar el entorno

Requisitos previos:

- **Docker** (PostGIS `postgis/postgis:17-3.7-alpine`)
- **Go** ≥ 1.25 (el proyecto fija toolchain 1.26)
- **Node.js** ≥ 22 (el proyecto fija `22.14.0` en `.nvmrc`)
- **pnpm** `10.12.1` (único gestor permitido)
- **`uv`** solo para regenerar el ETL

#### Paquete / demo (un solo comando idempotente)

```powershell
pnpm demo
```

Ese comando: levanta PostGIS, siembra los lugares, compila el bundle web y la API, arranca el servidor y espera disponibilidad.

- Abrir **http://localhost:8080** (Go sirve SPA + activos + API en el mismo origen).
- Comprobar: `curl http://localhost:8080/api/ready` → `{"dataset_id":…,"tier":"demo","analytical_ready":false}`.

#### Desarrollo

```powershell
pnpm db:up        # PostGIS (+ esquema)
pnpm dev          # API en :8080 y Vite en :5173 (proxy /api)
```

#### Semilla de lugares

La aplica `pnpm demo`; manualmente:

```powershell
docker cp infra/seed_places.sql ojo-del-valle-db-1:/tmp/seed_places.sql
docker exec ojo-del-valle-db-1 psql -U ojo_del_valle -d ojo_del_valle -f /tmp/seed_places.sql
```

La semilla es **idempotente** (`place_seed_registry`): no duplica, no pisa ediciones y no restaura lugares borrados.

#### Verificación

```powershell
pnpm test        # go test ./... + vitest
pnpm typecheck   # TypeScript
pnpm build       # binario Go + bundle web
pnpm lint        # go vet + typecheck
```

#### Datos de prueba

18 lugares reales de Tarija en cinco categorías (telecom, salud, educación, transporte, espacios públicos) con coordenadas verificadas de OSM y cotas del DEM, y escenarios que se guardan/recuperan desde el panel de escenarios.

#### Benchmark del motor de viewshed

`pnpm bench:replay` reproduce el escenario de medición del plan (docs/04 §3): carga la generación publicada desde disco (sin base de datos), calienta, repite cada operación y reporta mediana/p95/máximo junto al presupuesto del PRD §6.1 (1 torre ≤150 ms, 5 torres ≤400 ms, perfil ≤20 ms, métricas ≤250 ms). Además valida la máscara optimizada contra el oráculo de referencia celda por celda: exige **0 discrepancias** (bit-idéntica) y escribe el resultado en `bench/bench-replay.json` (no versionado).

El motor usa una ruta optimizada (índice lineal del DDA sin recalcular la celda, distancia al centro ya calculada) que reproduce la aritmética del oráculo exactamente: mismas máscaras, mismas métricas, ~13× más rápido en el radio de estrés de 8 km. El oráculo original queda exportado como `TowerMaskOracle` como referencia de validación. La aproximación por barrido angular (más rápida, pero con ~1,4–1,8 % de celdas sobre-visibles) **no** se adoptó por defecto: cambiaría resultados analíticos y requiere aprobación explícita.

#### Paquete de base de datos para otra CPU

Requisitos en la CPU de destino: Docker con la imagen `postgis/postgis:17-3.7-alpine` disponible offline, y el mismo `data/processed` empaquetado (mismo `dataset_id`). El esquema y PostGIS los crea `pnpm db:up`; los **datos** se mueven como volcado lógico:

```powershell
# En la máquina de origen: genera dist/ojo-del-valle.dump
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/export-db.ps1

# En la CPU de destino, con PostGIS ya levantado: restaura solo si la base está vacía
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/import-db.ps1
```

El volcado incluye `categories`, `places`, `place_seed_registry`, los escenarios guardados (`scenarios`, `scenario_towers`) y `dataset_state` (la identidad que `/api/ready` compara contra la generación publicada). La restauración es transaccional y se niega a pisar una base con datos de catálogo; `-Force` la reemplaza a propósito. Al terminar imprime el conteo restaurado de cada tabla. `dist/` no se versiona: copiar el `.dump` junto con `data/processed/` dentro del paquete.
