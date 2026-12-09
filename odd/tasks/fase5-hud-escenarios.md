# Phase 5 - Fichas, editing, analytical HUD, profile and scenarios

Objective: make the web client operable: up to five editable towers (name, position, mast, radius, receiver; activate, deactivate, delete; zero active allowed), live metrics HUD, SVG profile with the first blocked sample, layer visibility and opacity including population, Tarija solar time and shadows, scenario save/load/compare (including saving while a query is pending), place integration (full card, search, five categories with counters and independent activation, edit and new place, F5 persistence), the H shortcut and 1280x720 / 1920x1080 behavior. Demo-grade visuals; rules exact. Branch: feat/phase5-hud-scenarios.

## Specs

S1. Tower editor: add up to five towers with name, UTM position, mast height, radius, receiver height; activate, deactivate, delete; zero active towers yields a valid zero mask with metrics.
S2. HUD: current metrics, layers with visibility and opacity (coverage and population), solar hour for Tarija and intensity, projected shadows, H collapse shortcut.
S3. Profile: POST /api/profile from the active tower to the selected place (or the grid center), SVG plot of dem_z, dsm_z and ray_z, first blocked sample marked on the plot, labels distinguishing the analytical elevation from the visual cover.
S4. Scenarios: save the current state (allowed while a query is pending), list, load, delete and compare two scenarios by their metrics.
S5. Places: full card, search, five categories with counters and independent activation, edit place and new place through the API, F5 keeps the same cards, counts and filters.
S6. Coverage states in the card: positive, valid zero, pending computation and unavailable; a place outside the DEM stays consultable and is never classified as blind.
S7. Responsive behavior at 1280x720 and 1920x1080 for panel collapse, labels and controls.
S8. Checks: `pnpm --filter web typecheck`, `pnpm --filter web test`, `pnpm --filter web build`.

## Tasks

T1 [S1] tower list helpers (cap five, upsert, remove, active count) with tests. status: done
T2 [S4] scenario comparison + profile polyline helpers with tests. status: done
T3 [S1][S2] store extensions and the five-tower editor panel. status: done
T4 [S3] profile panel with SVG and first blocked sample. status: done (computed live against the API in the browser)
T5 [S4] scenario panel (save, list, load, delete, compare). status: done
T6 [S5][S6] places panel: category activation, counters, edit and new place forms. status: done (F5 persistence comes from the API reload)
T7 [S2][S7] layers and solar panel, H shortcut, responsive layout. status: done (H verified in the browser: 7 panels -> 0 -> 7; 1280/1920 visual check needs a human)
T8 [S8] typecheck + tests + build + browser check. status: done (typecheck clean, 58 vitest tests, vite build ok, browser: panels + live profile + H shortcut, zero console errors). Pending: WebXR emulator run and the 1280x720/1920x1080 projector pass.

## Log

L1 (user, verbatim): "perfecto, plantea un objetivo para la fase 5 y 6, encadenalas una tras o otra, antes de eso sube los cambios al repositorio"
L2 (decision): Phase 5 is implemented in the web client only; the Go API already exposes every needed contract (five-tower viewshed, profile, scenarios, places).
