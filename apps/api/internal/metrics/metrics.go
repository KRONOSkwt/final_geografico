// Package metrics computes the territorial metrics of a coverage mask (docs/02 section 5.2).
package metrics

import (
	"time"

	"ojo-del-valle/api/internal/generation"
)

const (
	// CellAreaKm2 is 12.5 m x 12.5 m = 156.25 m2 expressed in km2.
	CellAreaKm2 = 156.25 / 1_000_000.0
	// AOIAreaKm2 is the fixed coverage percentage denominator (144 km2).
	AOIAreaKm2 = 144.0
)

// RedundancyCounts is the histogram of coverage levels.
type RedundancyCounts struct {
	Level0     int `json:"level_0"`
	Level1     int `json:"level_1"`
	Level2     int `json:"level_2"`
	Level3Plus int `json:"level_3_plus"`
}

// Timing records compute and metrics durations in milliseconds.
type Timing struct {
	Compute float64 `json:"compute"`
	Metrics float64 `json:"metrics"`
}

// Metrics is the VSH1 JSON payload (docs/02 section 5.3).
type Metrics struct {
	AreaCoveredKm2    float64          `json:"area_covered_km2"`
	BlindAreaKm2      float64          `json:"blind_area_km2"`
	CoveragePct       *float64         `json:"coverage_pct"`
	RedundancyCounts  RedundancyCounts `json:"redundancy_counts"`
	BuildingsCovered  int              `json:"buildings_covered"`
	BuildingsTotal    int              `json:"buildings_total"`
	BuildingsPct      *float64         `json:"buildings_pct"`
	PopulationCovered float64          `json:"population_covered"`
	PopulationTotal   float64          `json:"population_total"`
	PopulationPct     *float64         `json:"population_pct"`
	TimingMs          Timing           `json:"timing_ms"`
}

// Compute derives every metric from the reduced mask and the generation IDX1.
func Compute(mask []uint8, index generation.Index, computeDuration time.Duration) Metrics {
	start := time.Now()

	counts := RedundancyCounts{}
	covered := 0
	for _, value := range mask {
		switch {
		case value == 0:
			counts.Level0++
		case value == 1:
			counts.Level1++
			covered++
		case value == 2:
			counts.Level2++
			covered++
		default:
			counts.Level3Plus++
			covered++
		}
	}

	areaCovered := float64(covered) * CellAreaKm2
	blind := float64(len(mask)-covered) * CellAreaKm2

	buildingsCovered := 0
	for _, building := range index.Buildings {
		for _, cell := range building.Cells {
			if mask[cell] >= 1 {
				buildingsCovered++
				break
			}
		}
	}

	var populationTotal, populationCovered float64
	for _, group := range index.PopGroups {
		weight := float64(group.PerCell)
		populationTotal += weight * float64(len(group.Cells))
		for _, cell := range group.Cells {
			if mask[cell] >= 1 {
				populationCovered += weight
			}
		}
	}

	buildingsTotal := len(index.Buildings)
	result := Metrics{
		AreaCoveredKm2:    areaCovered,
		BlindAreaKm2:      blind,
		CoveragePct:       pct(areaCovered, AOIAreaKm2),
		RedundancyCounts:  counts,
		BuildingsCovered:  buildingsCovered,
		BuildingsTotal:    buildingsTotal,
		BuildingsPct:      pct(float64(buildingsCovered), float64(buildingsTotal)),
		PopulationCovered: populationCovered,
		PopulationTotal:   populationTotal,
		PopulationPct:     pct(populationCovered, populationTotal),
		TimingMs: Timing{
			Compute: float64(computeDuration.Microseconds()) / 1000.0,
			Metrics: float64(time.Since(start).Microseconds()) / 1000.0,
		},
	}
	return result
}

func pct(numerator, denominator float64) *float64 {
	if denominator == 0 {
		return nil
	}
	value := numerator / denominator * 100.0
	if value < 0 {
		value = 0
	}
	if value > 100 {
		value = 100
	}
	return &value
}
