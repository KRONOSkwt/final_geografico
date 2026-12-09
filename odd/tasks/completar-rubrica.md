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

S7. Spanish interface: the visible UI text is in Spanish (`lang="es"`, buttons, labels, placeholders, aria-labels, map readout, VR button, comparison metrics). Verbatim user request: "el sistema debe estar (dentro de lo posible) en español". Technical data (table names, UTM, API names) stays as-is.

S8. Opaque sidebar: the left panel column is fully opaque, not translucent. Verbatim user request: "quiero que el sidebar no sea translucido".

S9. New-place map marker: after clicking the 2D map in "Nuevo lugar" mode, a pulsing marker stays at the picked point until the form closes, the coordinate fields flash briefly, and "Elegir otro punto" re-enables picking. Verbatim user request: "donde haga click para que se pongan las coordenadas (en la parte de nuevo lugar) estaria bien que deje alguna marca, algo bonito con alguna microinteraccion, un punto que tenga pulsaciones o algo por el estilo".

S10. Focused new-place mode: while the new-place form is open (picking or with a picked point), the sidebar shows only that form, with a solid (non-translucent) background. Verbatim user request: "lo unico que me gustaria es que el formulario para poner todos los datos sea lo unico que salga en el sidebar luego de poner nuevo punto asi no hya informacion que no importa en ese momento y me pueda concentrar netamente en agregar el punto nuevo, tambien cuando entro en modo agregar nuevo lugar el sidebar de nuevo se vuelve translucido".

S11. Spanish form validation: the place form validates like the API (name, category, description, useful data, finite coordinates, inside the study area) and every error the user sees is in Spanish, including the API's known messages. Verbatim user report: "los textos de validacion del formulario estan en ingles".

S12. Cancel leaves pick mode completely: Cancelar clears the picking flag, the draft, the map preview and the form, in both the 2D and the 3D views. Verbatim user report: "cuando pongo cancelar despues de poner nuevo lugar se queda en modo 'nuevo lugar' y no me lleva al mapa que tenemos normalmente iluminado y con las sonas definidas".

## Tasks

- T1 [S1] README team names — inline — done (8380b3d)
- T2 [S2] marker float + selected pulse ring, pure animation helpers with tests — inline — done (ddcb60e); RED observed, then 3 new tests green
- T3 [S3] place-pick mode on the 2D map with store tests — inline — done (e74faf4); RED observed, then 4 new tests green
- T4 [S4] PostGIS export/restore scripts and README instructions; Risk item 5 (delivery/packaging) — inline — done (88bcaa1); verified against the live container (dump lists categories, places, place_seed_registry, scenarios, scenario_towers with data; the guard refused with 18 places)
- T5 [S5] defense video script document — inline — done (0356a4f) (`odd/tasks/guion-video-defensa.md`)
- T6 [S6] objective recorded only (this document) — inline — done
- T7 [S7] Spanish interface across every web panel, map and VR button, plus `lang="es"` and the comparison labels with their tests — inline — done (a07dd88)
- T8 [S8] opaque sidebar (`bg-slate-950` on the aside) — inline — done (a07dd88)
- T9 [S9] pulsing picked-point marker, field flash and re-pick button, with a store test for the preview lifecycle — inline — done (e70b696); RED observed, then 66/66 green
- T10 [S10] sidebar focused on the new-place form (other panels hidden with CSS, never unmounted) and solid backgrounds — inline — done (519a1fd)
- T11 [S11] Spanish place-form validation and server-message translation with tests — inline — done (8e7a7fd); RED observed, then 73/73 green
- T12 [S12] Cancel fully resets pick mode; 3D terrain clicks pick the place instead of moving the tower — inline — done (ac5e5a7); RED observed on the cancel test

Route declaration: every task is inline. No writer trigger fires: parallel writers in one worktree are not allowed and the context backstop is not reached. T4 names Risk item 5, so it gets an independent verifier after its own checks.

## Log

L1 (user, verbatim): "los integrantes son Sebastian Garron Vaca y Daniel Cortez Huet,vamos con todo menos con el 6, plantea un objetivo para eso"

L2: Gap analysis against `docs/05` confirmed 2 code gaps (S2, S3) and 3 deliverable/doc gaps (S1, S4, S5); S6 is evidence only. Evidence: `PlaceMarkers.tsx` static spheres; `Map2DView.tsx` click always moves the active tower; README header blank; `demo.ps1` has no dump/restore; no video script.

L3: T2/T3 test-first. RED: 3 test files failed (missing `markerAnimation`, `clickIntent`, and the store actions). GREEN after implementation: `pnpm typecheck` exit 0 and `pnpm --filter web test` 65/65 (58 existing + 7 new). The map click now routes through `resolveClickIntent`; picking a place never touches the tower array (asserted by reference identity).

L4: T4 verified against the running `ojo-del-valle-db-1`: `export-db.ps1` produced a 14.1 KiB custom dump; `pg_restore -l` lists TABLE and TABLE DATA for `categories`, `places`, `place_seed_registry`, `scenarios`, `scenario_towers`; `import-db.ps1` refused to overwrite and exited 0 while the database has 18 places.

L5 (user, verbatim): "quiero que el sidebar no sea translucido y tambien me gustaria que al poner new place me deje poner un punto en el mapa y que se pongan automaticamente la latitud y longitud, otra cosa, el sistema debe estar (dentro de lo posible) en español"

L6: The independent verifier of T4 returned FAIL: CRITICAL B1 (the dump omitted `dataset_state`, so a fresh target fails `/api/ready`; confirmed in `etl/src/05_load_postgis.py:152` and `apps/api/internal/httpapi/api.go:135-139`), plus W1-W4 and S1-S2. T4 was reopened and fixed in d0a9185: export includes `dataset_state`, restore is `--single-transaction --exit-on-error`, the guard counts every catalog table, and the post-restore check prints all counts. Re-verified: probe restore into `odv_probe` restored 5 categories, 18 places, 18 registry, 1 dataset_state (`tarija-67dff7da0605`); the guard refused with 37 rows. Recheck delegated to the same verifier session.

L7: The new-place-by-map-click flow (T3) was already committed in e74faf4; the running demo served the previous bundle, so a browser refresh is required. `apps/web/dist` was rebuilt; the served bundle now contains the new UI. `pnpm typecheck` 0, `pnpm test` 65/65 (Go + vitest), `pnpm build` OK after the Spanish translation.

L8 (user, verbatim): "esta bien, pero tambien donde haga click para que se pongan las coordenadas (en la parte de nuevo lugar) estaria bien que deje alguna marca, algo bonito con alguna microinteraccion, un punto que tenga pulsaciones o algo por el estilo"

L9: T9 test-first. RED: the new preview-lifecycle test failed (no `placePreview`). GREEN: `placePreview` survives the form consuming `placeDraft` and clears on cancel; the 2D map renders a Leaflet `divIcon` with CSS pulse rings (`place-pulse`) and a pop-in dot (`place-pop`); the coordinate inputs flash with an orange ring for 1.4 s; "Elegir otro punto" restarts picking. `pnpm typecheck` 0, `pnpm --filter web test` 66/66, web build OK.

L10 (user, verbatim): "esta casi perfecto, lo unico que me gustaria es que el formulario para poner todos los datos sea lo unico que salga en el sidebar luego de poner nuevo punto asi no hya informacion que no importa en ese momento y me pueda concentrar netamente en agregar el punto nuevo, tambien cuando entro en modo agregar nuevo lugar el sidebar de nuevo se vuelve translucido"

L11: T10 (commit 519a1fd). `placeFocused = placePick || placePreview !== null` derives the focused mode without new state. The other sidebar panels stay mounted inside a `hidden` wrapper (CSS `display: none`, not unmounted), so the open form keeps its local state, and `PlacesPanel` renders only the form while focused. The panel and form now carry solid backgrounds (`bg-slate-950` / `bg-slate-900`); no opacity or backdrop utility exists anywhere in the web source, so the perceived translucency is removed by the opaque focused card. UI-only change: no component-test infrastructure exists in the project, so it is covered by `pnpm typecheck` 0, `pnpm --filter web test` 66/66 and a successful web build; the store logic is unchanged.

L12 (user, verbatim): "esta casi perfecto, lo unico es que los textos de validacion del formulario estan en ingles, y tambien cuando pongo cancelar despues de poner nuevo lugar se queda en modo \"nuevo lugar\" y no me lleva al mapa que tenemos normalmente iluminado y con las sonas definidas"

L13: T11/T12 test-first. Cause of the cancel report: in the 3D view a terrain click while picking moved the tower and never left pick mode (the sidebar stayed focused). Fixed: `cancelPlacePick` now clears pick, draft and preview; `TowerPlacement` sets the place coordinates from a 3D terrain hit while picking (via `inverseUtm`). The form validates in Spanish before the request (`lib/placeForm.ts`) and translates the API's known messages by message and by code. RED: the new form test file failed (missing module) and the cancel test failed (draft survived). GREEN: `pnpm typecheck` 0, `pnpm --filter web test` 73/73, web build OK.
