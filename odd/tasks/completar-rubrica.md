# Completar rúbrica (Modalidad A)

Objective: close the graded gaps between `docs/05-ADENDA-RUBRICA-MODALIDAD-A.md` and the code on `main`, except the manual acceptance evidence (S6), which is scoped as an objective only.
Branch: `feat/rubric-completion` · Delivery: single PR (forecast well under 400 authored lines) · Runner: `pnpm test` (Go + vitest), `pnpm typecheck`, `pnpm build`.

## Specs

S1. README team names: the header must list the team exactly as the user wrote it: "Sebastian Garron Vaca y Daniel Cortez Huet". No accents added, no extra names.

S2. VR marker animation (`docs/05` §3.2(2), verbatim): "Los marcadores flotan suavemente y el marcador seleccionado muestra un anillo de pulso animado y cambio de escala para destacarlo sobre la topografía de Tarija." Applies to the 3D/VR view. Must not break the existing selection click or the demand/street frameloop contract.

S3. New place by 2D map click (`docs/05` §3.1(4), verbatim): "Botón **'Nuevo lugar'** para hacer clic en el mapa 2D y registrar un punto georreferenciado nuevo (`POST /api/places`)." The change persists after F5. A normal 2D click (not picking) keeps moving the active tower exactly as today.

S4. PostGIS package for the target CPU (`docs/04` Fase 6, verbatim): "imagen PostGIS exportada para la CPU de destino, configuración local, carga restaurable con escenarios". Provide an export and a guarded restore path plus README instructions. Restore must refuse to clobber a non-empty database unless explicitly forced.

S5. Defense video script (`docs/05` §7.2, verbatim flow, < 10 minutes): produce the recording script/storyboard for the four required steps. The video file itself is out of scope for this change.

S6. (Objective only, not executed) Manual acceptance evidence. Objective: produce a dated verification record with one screenshot or clip per item and an explicit pass/fail, for (a) WebXR headset or emulator enter → exit → re-enter without reload, (b) real street-level collision and selection click, (c) projector output at the defense resolution, (d) Leaflet basemap alignment plus pan/zoom performance, (e) defense video rehearsal. Closing criterion: 5/5 with attached evidence and date; any failure opens a bug with reproduction steps. No code change is authorized by this objective.

## Tasks

- T1 [S1] README team names — inline — done (8380b3d)
- T2 [S2] marker float + selected pulse ring, pure animation helpers with tests — inline — done (ddcb60e); RED observed, then 3 new tests green
- T3 [S3] place-pick mode on the 2D map with store tests — inline — done (e74faf4); RED observed, then 4 new tests green
- T4 [S4] PostGIS export/restore scripts and README instructions; Risk item 5 (delivery/packaging) — inline — done (88bcaa1); verified against the live container (dump lists categories, places, place_seed_registry, scenarios, scenario_towers with data; the guard refused with 18 places)
- T5 [S5] defense video script document — inline — done (0356a4f) (`odd/tasks/guion-video-defensa.md`)
- T6 [S6] objective recorded only (this document) — inline — done (0356a4f)

Route declaration: every task is inline. No writer trigger fires: parallel writers in one worktree are not allowed and the context backstop is not reached. T4 names Risk item 5, so it gets an independent verifier after its own checks.

## Log

L1 (user, verbatim): "los integrantes son Sebastian Garron Vaca y Daniel Cortez Huet,vamos con todo menos con el 6, plantea un objetivo para eso"

L2: Gap analysis against `docs/05` confirmed 2 code gaps (S2, S3) and 3 deliverable/doc gaps (S1, S4, S5); S6 is evidence only. Evidence: `PlaceMarkers.tsx` static spheres; `Map2DView.tsx` click always moves the active tower; README header blank; `demo.ps1` has no dump/restore; no video script.

L3: T2/T3 test-first. RED: 3 test files failed (missing `markerAnimation`, `clickIntent`, and the store actions). GREEN after implementation: `pnpm typecheck` exit 0 and `pnpm --filter web test` 65/65 (58 existing + 7 new). The map click now routes through `resolveClickIntent`; picking a place never touches the tower array (asserted by reference identity).

L4: T4 verified against the running `ojo-del-valle-db-1`: `export-db.ps1` produced a 14.1 KiB custom dump; `pg_restore -l` lists TABLE and TABLE DATA for `categories`, `places`, `place_seed_registry`, `scenarios`, `scenario_towers`; `import-db.ps1` refused to overwrite and exited 0 while the database has 18 places.
