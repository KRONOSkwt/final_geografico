# Phase 7 — Motor de viewshed: rendimiento y validación

Objective: bring the 8 km viewshed engine inside the PRD §6.1 backend budgets without
changing analytical results, and deliver the measurement/validation evidence the plan
§3 requires (`pnpm bench:replay`), which Phase 6 did not ship.
Branch: `feat/phase7-engine-perf`. Delivery: single PR. Test runner: `go test ./...` (Go),
`pnpm test` (web), `go test ./cmd/bench` runs the benchmark.

## Specs

- **S1 — Preserve results exactly.** The optimized per-tower visibility mask MUST be
  bit-identical to the reference oracle (`Evaluate`) for every cell, on the real
  generation, at every radius (validated at 200, 800, 3500 and 8000 m). No cell may flip
  from visible to blocked or vice versa.
- **S2 — Keep the oracle as reference.** Retain the current per-pair DDA oracle as
  `TowerMaskOracle` (exported) so profile semantics and validation keep using it. The
  default `TowerMask` becomes the optimized path with the same signature.
- **S3 — `pnpm bench:replay`.** Reproduce the documented measurement scenario (docs/04 §3):
  towers of 30 m mast, 2 m receiver, radius 8000 m, curvature on; one tower at cell
  (480,480); five towers adding (240,240),(240,720),(720,240),(720,720) in row,column
  order; profile (480,480)->(720,720) with 256 display samples. Record hardware, Go
  version, generation id, warm-up, repetitions, and median/p95/max per operation next to
  the PRD budget.
- **S4 — Validate in the benchmark.** `bench:replay` compares the optimized one-tower mask
  against `TowerMaskOracle` at the scenario radius and reports the disagreement count
  (must be 0). With `-strict` it exits non-zero when any operation exceeds its budget.
- **S5 — Analytical honesty.** Record measured values and budgets verbatim; never fabricate
  acceptance. Keep `analytical_ready=false` untouched. Document that PRD acceptance
  figures are taken on the target laptop and that the 8 km single-tower case is the stress
  ceiling.
- **S6 — All checks stay green.** `go test ./...`, `go vet ./...`, `pnpm test`,
  `pnpm typecheck`, `pnpm build` pass, and previously measured coverage numbers are
  unchanged because the mask is identical.

Assumptions:
- A1: The measured laptop is not the acceptance laptop; dev numbers are indicative. (docs/04 §3)
- A2: The optimized path is the right production default because it is strictly faster with
  no analytical change; any approximation would need explicit sign-off (docs/04 §1, §3).

## Tasks

- T1 [S1,S2] Implement bit-identical fast `TowerMask`; rename old body to `TowerMaskOracle`. status: done
  (`apps/api/internal/viewshed/viewshed.go`: `TowerMask` fast, `visibleFast`, `TowerMaskOracle`).
- T2 [S1] Add bounded equality test fast vs oracle on the real generation (short radii). status: done
  (`real_data_test.go`: `TestRealGenerationViewshedAndProfile` asserts 0 flips at r=400; 8 km equality in bench `-validate`).
- T3 [S3,S4] Finalize `apps/api/cmd/bench`: scenario, oracle validation, timing, JSON, strict. status: done
  (scenario towers/radius/profile, `-validate` oracle diff, `-json`, `-strict`).
- T4 [S3] Add root `bench:replay` script and document usage. status: done (`package.json` `bench:replay`; README §8.6).
- T5 [S5,S6] Update README with the Phase 7 engine status and measurement caveats. status: done (README §4, §8.6, §11).
- T6 [S6] Run all checks and commit on `feat/phase7-engine-perf`. status: done (this branch's commit).

## Log

- L1 (user): "vamos por la fase 7, plantea el objetivo hasta terminar la fase 7" — choice:
  "Optimizar motor + validar": implement the optimized sweep, validate cell-by-cell against
  the oracle, measure disagreement and demonstrate the 150/400 ms budgets; the oracle stays
  as reference.
- L2 (measurement): direct oracle = 3.04 s (1 tower, 8 km), 13.2 s (5 towers). PRD §6.1:
  1 tower ≤150 ms (ideal <50), 5 towers ≤400 ms (ideal <150), profile ≤20, metrics ≤250.
- L3 (experiment): exact, allocation-free, linear-index inlined DDA is bit-identical to the
  oracle (0 disagreements at 200/800/3500/8000 m) and runs ~185 ms at 8 km (16.4×). Hoisting
  the division (slope) leaves 0 disagreements but does not change the time (memory/branch
  bound). Worker count does not move it (16 logical CPUs saturated).
- L4 (experiment): the angular radial sweep meets the time budget (~52 ms single-thread) but
  disagrees 1.4–1.8 % of cells (mostly over-visibility) — does not "coincide" with the
  oracle, so it is not adopted for the analytical path without explicit sign-off (docs/04 §1).
- L5 (decision): adopt the exact bit-identical engine as the production default (strict
  improvement, no semantic change). Ship `bench:replay` + cell-by-cell validation. Report the
  8 km single-tower gap and the sweep trade-off honestly for the target-laptop acceptance run.
- L6 (measured, `go run ./cmd/bench -reps 10 -warmup 2`, dev laptop 16 CPUs, go1.27): 1 tower
  median 163.1 ms (p95 190.2) vs 150 → 1.09× over; 5 towers median 508.6 ms (p95 531.3) vs
  400 → 1.27× over; profile 0.0 ms ✓; metrics 1.6 ms ✓. Oracle validation **bit-identical,
  0 disagreements** (oracle 2201.7 ms → 163 ms ≈ 13.5×). Coverage identical to the oracle:
  49.642 km², 451 buildings, 118 867 population. JSON at `bench/bench-replay.json` (gitignored).
- L7 (checks): `go test ./...`, `go vet ./...`, `pnpm test` (58 web + Go), `pnpm typecheck`,
  `pnpm build` all green. Coverage numbers unchanged because the mask is identical (S6).
- L8 (honesty): the 8 km budgets are met on neither the exact engine nor demonstrated on this
  laptop; at the demo's real 3.5 km default radius the exact engine is well within budget
  (~35 ms projected). The sweep would meet the 8 km budget but changes results, so it stays an
  explicit, unadopted option. Acceptance figures are the target laptop's to measure (A1).
