package vsh1

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	metrics := []byte(`{"area_covered_km2":1.5,"coverage_pct":1.04}`)
	mask := make([]byte, MaskBytes)
	mask[0], mask[7], mask[MaskBytes-1] = 1, 3, 5

	packed, err := Pack(metrics, mask)
	if err != nil {
		t.Fatalf("Pack: %v", err)
	}
	if string(packed[:4]) != Magic {
		t.Fatalf("magic = %q", packed[:4])
	}
	if got := binary.LittleEndian.Uint32(packed[4:8]); got != uint32(len(metrics)) {
		t.Fatalf("json length = %d, want %d", got, len(metrics))
	}

	gotMetrics, gotMask, err := Unpack(packed)
	if err != nil {
		t.Fatalf("Unpack: %v", err)
	}
	if !bytes.Equal(gotMetrics, metrics) {
		t.Fatalf("metrics mismatch: %s", gotMetrics)
	}
	if !bytes.Equal(gotMask, mask) {
		t.Fatal("mask mismatch")
	}
}

func TestPackRejectsInvalidMask(t *testing.T) {
	metrics := []byte(`{}`)
	if _, err := Pack(metrics, make([]byte, MaskBytes-1)); err == nil {
		t.Fatal("short mask must be rejected")
	}
	bad := make([]byte, MaskBytes)
	bad[100] = 6
	if _, err := Pack(metrics, bad); err == nil {
		t.Fatal("mask value 6 must be rejected")
	}
}

func TestUnpackRejectsInvalid(t *testing.T) {
	valid, err := Pack([]byte(`{"a":1}`), make([]byte, MaskBytes))
	if err != nil {
		t.Fatal(err)
	}
	cases := map[string][]byte{
		"bad magic":       append([]byte("XXXX"), valid[4:]...),
		"truncated":       valid[:len(valid)-1],
		"trailing":        append(append([]byte{}, valid...), 0),
		"short header":    valid[:5],
	}
	for name, raw := range cases {
		t.Run(name, func(t *testing.T) {
			if _, _, err := Unpack(raw); err == nil {
				t.Fatalf("%s: expected an error", name)
			}
		})
	}

	outOfRange := append([]byte{}, valid...)
	outOfRange[len(outOfRange)-1] = 9
	if _, _, err := Unpack(outOfRange); err == nil {
		t.Fatal("a mask byte outside 0-5 must be rejected")
	}
}
