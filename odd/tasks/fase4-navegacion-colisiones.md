# Phase 4 - Navigation, interaction and collisions

Objective: `CameraRig` with orbit, first-person street, tower top and WebXR; dynamic collision against mesh footprints/heights through a local index and a swept volume test; DEM-driven walking that rejects slopes > 35 deg or jumps > 0.30 m; building selection through BUI1 face index + `building_triangle_ids.bin` -> `GET /api/buildings/:id`; place actions (view in VR, explore, teleport 1:1), visual highlight and offline tone with mute; keyboard/mouse/USB gamepad through `useFrame` with no React state per frame. Demo-grade visuals; contracts and rules exact. Branch: feat/phase4-navigation. Test runner: `pnpm --filter web test` and `pnpm --filter web typecheck`.

## Specs

S1. Local camera rules (docs/02 section 6.1): street eye `Y = DEM_interpolado - z_base + 1.70 m`; tower top `Y = DSM(tower cell) + mast - z_base`; orbit is a tactical maqueta over the same metric world; WebXR enters/exits/re-enters the same metric world.
S2. Collision: local uniform index over BUI1 triangles; a swept horizontal segment with a body Y range blocks on wall triangles (2D AABB + Y span overlap); sliding along one axis when blocked; no walking through walls, alley gaps stay walkable.
S3. Terrain rules: reject a step when the slope exceeds 35 degrees or the DEM jump exceeds 0.30 m; reject outside the DEM.
S3. Input: keyboard (WASD/arrows, shift sprint) and USB gamepad axes with a dead zone, aggregated without React renders per frame.
S4. Selection: raycast face index -> `triangleIds[faceIndex]` -> building id -> API; a two-triangle mesh with distinct ids selects either triangle and recovers its building; the card uses the accepted mask for coverage.
S5. Places integration: "View in VR", "Explore this place in VR" and "Teleport here (1:1)" with valid destinations and without terrain.
S6. Feedback: selected building highlight mesh; offline tone on place selection and tower placement; mute silences it without audio files.
S7. Tests: collision (wall blocks, alley passes, above-roof passes), slope/jump rejection, camera Y formulas, input aggregation with a fake gamepad, triangle-to-building mapping (overlapping triangles with distinct ids).
S8. Checks: `pnpm --filter web typecheck`, `pnpm --filter web test`, `pnpm --filter web build`.

## Tasks

T1 [S1][S3] camera math + input aggregation modules with tests. status: done (eye/tower heights, pitch clamp, yaw wrap, step rules, dead zone)
T2 [S2][S3] collision index + swept move + slope rules with tests. status: done (wall blocks, alley passes, above-roof passes, sliding, outside buckets clear)
T3 [S4] triangle-to-building selection module with tests. status: done (overlapping triangles with distinct ids)
T4 [S6] offline tone module + mute decision with tests. status: done (mute decision tested; playback is browser-only)
T5 [S1][S2] CameraRig and street movement in the scene (useFrame, no per-frame React state). status: done (orbit/street/tower modes, DEM Y, collision, slope/jump; gamepad via useFrame)
T6 [S4][S6] building click selection, highlight and card with accepted-mask coverage. status: done (code complete; canvas click not automatable here)
T7 [S5] place actions (view/explore/teleport) wired to the store. status: done
T8 [S8] typecheck + tests + build + browser check. status: done (typecheck clean, 51 vitest tests, vite build ok, browser: canvas + camera buttons + metrics, zero console errors). Pending: WebXR enter/exit/re-entry (needs headset or emulator) and a human walk-through of collision/selection.

## Log

L1 (user, verbatim): "vamos con toda la fase 4, plantea un objetivo de la fase 4"
L2 (decision): the client loads dsm.bin as well (public asset) because tower-top height and selection cards need the DSM; the server still owns every analytical viewshed.
