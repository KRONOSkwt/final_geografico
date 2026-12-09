package generation

import (
	"encoding/binary"
	"fmt"
	"math"
)

// BuildingCells is one IDX1 building entry: its id and the grid cells its
// clipped footprint intersects with positive area, ascending.
type BuildingCells struct {
	ID    uint32
	Cells []uint32
}

// PopGroup is one IDX1 population entry: a per-cell weight and the cells sharing it.
type PopGroup struct {
	PerCell float32
	Cells   []uint32
}

// Index is the parsed IDX1 metrics index.
type Index struct {
	Buildings []BuildingCells
	PopGroups []PopGroup
}

const idx1Magic = "IDX1"

// ParseIndex decodes and validates metrics_index.bin (docs/04 section 1.3).
// All size checks run before any slice allocation.
func ParseIndex(data []byte, cellCount int) (Index, error) {
	if len(data) < 12 {
		return Index{}, fmt.Errorf("IDX1: truncated header (%d bytes)", len(data))
	}
	if string(data[:4]) != idx1Magic {
		return Index{}, fmt.Errorf("IDX1: bad magic %q", string(data[:4]))
	}
	buildingCount := binary.LittleEndian.Uint32(data[4:8])
	popGroupCount := binary.LittleEndian.Uint32(data[8:12])

	// Pass 1: size validation only.
	offset := uint64(12)
	for i := uint32(0); i < buildingCount; i++ {
		if offset+6 > uint64(len(data)) {
			return Index{}, fmt.Errorf("IDX1: truncated building header at %d", offset)
		}
		k := uint64(binary.LittleEndian.Uint16(data[offset+4 : offset+6]))
		if k < 1 {
			return Index{}, fmt.Errorf("IDX1: building %d has k=0", i)
		}
		offset += 6 + 4*k
		if offset > uint64(len(data)) {
			return Index{}, fmt.Errorf("IDX1: truncated building cells at %d", offset)
		}
	}
	for i := uint32(0); i < popGroupCount; i++ {
		if offset+8 > uint64(len(data)) {
			return Index{}, fmt.Errorf("IDX1: truncated pop group header at %d", offset)
		}
		m := uint64(binary.LittleEndian.Uint32(data[offset+4 : offset+8]))
		if m < 1 {
			return Index{}, fmt.Errorf("IDX1: pop group %d has m=0", i)
		}
		offset += 8 + 4*m
		if offset > uint64(len(data)) {
			return Index{}, fmt.Errorf("IDX1: truncated pop group cells at %d", offset)
		}
	}
	if offset != uint64(len(data)) {
		return Index{}, fmt.Errorf("IDX1: trailing bytes after expected EOF (%d)", uint64(len(data))-offset)
	}

	// Pass 2: allocate and validate contents.
	index := Index{
		Buildings: make([]BuildingCells, 0, buildingCount),
		PopGroups: make([]PopGroup, 0, popGroupCount),
	}
	offset = 12
	seenIDs := make(map[uint32]bool, buildingCount)
	for i := uint32(0); i < buildingCount; i++ {
		id := binary.LittleEndian.Uint32(data[offset : offset+4])
		k := int(binary.LittleEndian.Uint16(data[offset+4 : offset+6]))
		offset += 6
		if id == 0 {
			return Index{}, fmt.Errorf("IDX1: building id 0 is invalid")
		}
		if seenIDs[id] {
			return Index{}, fmt.Errorf("IDX1: duplicate building id %d", id)
		}
		seenIDs[id] = true
		cells, err := readCellList(data[offset:offset+4*uint64(k)], k, cellCount, fmt.Sprintf("building %d", id))
		if err != nil {
			return Index{}, err
		}
		offset += 4 * uint64(k)
		index.Buildings = append(index.Buildings, BuildingCells{ID: id, Cells: cells})
	}
	for i := uint32(0); i < popGroupCount; i++ {
		weight := math.Float32frombits(binary.LittleEndian.Uint32(data[offset : offset+4]))
		m := int(binary.LittleEndian.Uint32(data[offset+4 : offset+8]))
		offset += 8
		if math.IsNaN(float64(weight)) || math.IsInf(float64(weight), 0) || weight < 0 {
			return Index{}, fmt.Errorf("IDX1: pop group %d has invalid weight %v", i, weight)
		}
		cells, err := readCellList(data[offset:offset+4*uint64(m)], m, cellCount, fmt.Sprintf("pop group %d", i))
		if err != nil {
			return Index{}, err
		}
		offset += 4 * uint64(m)
		index.PopGroups = append(index.PopGroups, PopGroup{PerCell: weight, Cells: cells})
	}
	return index, nil
}

func readCellList(raw []byte, count, cellCount int, label string) ([]uint32, error) {
	cells := make([]uint32, count)
	previous := int64(-1)
	for j := 0; j < count; j++ {
		cell := binary.LittleEndian.Uint32(raw[4*j : 4*j+4])
		if int(cell) >= cellCount {
			return nil, fmt.Errorf("IDX1: %s cell %d outside [0,%d)", label, cell, cellCount)
		}
		if int64(cell) <= previous {
			return nil, fmt.Errorf("IDX1: %s cells must be unique and ascending", label)
		}
		previous = int64(cell)
		cells[j] = cell
	}
	return cells, nil
}
