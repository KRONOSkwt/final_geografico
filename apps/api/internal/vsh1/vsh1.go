// Package vsh1 implements the VSH1 response container (docs/02 section 5.3):
// magic "VSH1" + uint32 LE JSON length + metrics JSON + 921600 coverage bytes.
package vsh1

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
)

const (
	// Magic is the 4-byte VSH1 header.
	Magic = "VSH1"
	// MaskBytes is the canonical 960x960 coverage mask size.
	MaskBytes = 921600
	// MaxLevel is the highest coverage value allowed in the mask.
	MaxLevel = 5
)

// Pack serializes one VSH1 body and validates the mask range and length.
func Pack(metricsJSON []byte, mask []byte) ([]byte, error) {
	if len(mask) != MaskBytes {
		return nil, fmt.Errorf("VSH1: mask must be %d bytes, got %d", MaskBytes, len(mask))
	}
	for i, value := range mask {
		if value > MaxLevel {
			return nil, fmt.Errorf("VSH1: mask value %d at index %d outside 0-%d", value, i, MaxLevel)
		}
	}
	out := make([]byte, 8+len(metricsJSON)+len(mask))
	copy(out[:4], Magic)
	binary.LittleEndian.PutUint32(out[4:8], uint32(len(metricsJSON)))
	copy(out[8:], metricsJSON)
	copy(out[8+len(metricsJSON):], mask)
	return out, nil
}

// Unpack decodes a VSH1 body, validating magic, exact length and mask range.
func Unpack(data []byte) (json.RawMessage, []byte, error) {
	if len(data) < 8 {
		return nil, nil, fmt.Errorf("VSH1: truncated header (%d bytes)", len(data))
	}
	if string(data[:4]) != Magic {
		return nil, nil, fmt.Errorf("VSH1: bad magic %q", string(data[:4]))
	}
	jsonLen := uint64(binary.LittleEndian.Uint32(data[4:8]))
	expected := uint64(8) + jsonLen + MaskBytes
	if uint64(len(data)) != expected {
		return nil, nil, fmt.Errorf("VSH1: expected %d bytes, got %d", expected, len(data))
	}
	metricsJSON := json.RawMessage(data[8 : 8+jsonLen])
	if !json.Valid(metricsJSON) {
		return nil, nil, fmt.Errorf("VSH1: metrics payload is not valid JSON")
	}
	mask := data[8+jsonLen:]
	for i, value := range mask {
		if value > MaxLevel {
			return nil, nil, fmt.Errorf("VSH1: mask value %d at index %d outside 0-%d", value, i, MaxLevel)
		}
	}
	return metricsJSON, mask, nil
}
