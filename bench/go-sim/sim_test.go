package main

import (
	"math"
	"testing"
)

// Deterministik: dua run 100 step dari seed sama menghasilkan checksum sama persis.
func TestDeterministik100Step(t *testing.T) {
	a := newSim()
	a.run(100)
	b := newSim()
	b.run(100)
	if a.checksum() != b.checksum() {
		t.Fatalf("checksum beda antar-run: %v vs %v", a.checksum(), b.checksum())
	}
}

// Tidak ada pos NaN/Inf setelah 500 step.
func TestTidakNaN500Step(t *testing.T) {
	s := newSim()
	s.run(500)
	for i := range s.ikan {
		f := &s.ikan[i]
		for nama, v := range map[string]float64{"x": f.x, "y": f.y, "z": f.z} {
			if math.IsNaN(v) || math.IsInf(v, 0) {
				t.Fatalf("ikan %d komponen %s tidak finite: %v", i, nama, v)
			}
		}
	}
}
