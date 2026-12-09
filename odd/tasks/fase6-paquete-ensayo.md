# Phase 6 - Package and defense rehearsal

Objective: one idempotent entry point that prepares the database, seeds, builds, starts and checks `/api/ready`; Go serves the SPA, the assets and the API under `http://localhost:8080`; root README with the startup ficha; all project checks green. Branch: feat/phase6-package.

## Specs

S1. Go serves the built web client on the same origin: non-API routes serve files from the web dist with an index.html fallback; unknown /api routes stay JSON 404; path traversal is impossible.
S2. `pnpm demo` is idempotent: PostGIS up, seed applied, web+API built, server started (or reused), `/api/ready` checked.
S3. Root README follows docs/04 section 2.2 (project name, team, modality, purpose, platform, dependencies, local run, test data).
S4. Checks: `pnpm test`, `pnpm typecheck`, `pnpm build`, `go vet ./...`.

## Tasks

T1 [S1] SPA handler in the Go API with tests. status: done
T2 [S2] scripts/demo.ps1 + package scripts. status: done (verified end to end: ready returned dataset tarija-67dff7da0605)
T3 [S3] root README. status: done
T4 [S4] checks. status: done (Go tests, 58 web tests, typecheck, go vet)

## Log

L1 (user, verbatim): "perfecto, plantea un objetivo para la fase 5 y 6, encadenalas una tras o otra, antes de eso sube los cambios al repositorio"
L2 (evidence): packaged SPA verified in the browser at http://localhost:8080: canvas present, coverage 23.973 km2 computed, 18 places listed, zero console errors.
L3 (honest pending): a true cold start needs a wiped PostGIS volume (destructive; requires the user's go-ahead) and a browser without cache; WebXR entry still needs a headset or emulator.
