// Benchmark steering ikan identik TS (bench/ts-sim/sim.ts):
// 42 ikan, 160 pellet tetap, 1 predator melingkar, 20000 step dt=1/60.
// Urutan operasi ditulis sama persis di kedua bahasa agar checksum bisa dibandingkan.
package main

import (
	"fmt"
	"math"
	"time"
)

const (
	jumlahIkan        = 42
	jumlahPellet      = 160
	jumlahStep        = 20000
	dt                = 1.0 / 60.0
	respDefault       = 2.6 // mengikuti pola default di Fish.ts (jalur non-predator)
	respPredator      = 6.0
	kecepatanPellet   = 2.6
	kecepatanPredator = 5.0
)

type ikan struct {
	x, y, z    float64
	vx, vy, vz float64
}

type pellet struct {
	x, y, z float64
}

type lcg struct {
	state uint32
}

// next: state = state*1664525 + 1013904223 (wrap uint32), rand = state / 2^32.
func (l *lcg) next() float64 {
	l.state = l.state*1664525 + 1013904223
	return float64(l.state) / 4294967296.0
}

type sim struct {
	ikan   []ikan
	pellet []pellet
}

// newSim: inisialisasi ikan lalu pellet berurutan dari LCG yang sama, vel awal 0.
func newSim() *sim {
	l := &lcg{state: 12345}
	s := &sim{
		ikan:   make([]ikan, jumlahIkan),
		pellet: make([]pellet, jumlahPellet),
	}
	for i := range s.ikan {
		s.ikan[i].x = -38 + l.next()*76
		s.ikan[i].y = 1 + l.next()*24
		s.ikan[i].z = -23 + l.next()*46
	}
	for i := range s.pellet {
		s.pellet[i].x = -38 + l.next()*76
		s.pellet[i].y = 1 + l.next()*24
		s.pellet[i].z = -23 + l.next()*46
	}
	return s
}

func (s *sim) step(step int) {
	angle := float64(step) * 0.01
	predX := 30 * math.Cos(angle)
	predY := 10 + 3*math.Sin(angle*2)
	predZ := 12 * math.Sin(angle)

	for i := range s.ikan {
		f := &s.ikan[i]

		// Pellet terdekat (jarak kuadrat dari pos).
		bestIdx := -1
		bestDistSq := math.Inf(1)
		for j := range s.pellet {
			p := &s.pellet[j]
			dx := p.x - f.x
			dy := p.y - f.y
			dz := p.z - f.z
			dsq := dx*dx + dy*dy + dz*dz
			if dsq < bestDistSq {
				bestDistSq = dsq
				bestIdx = j
			}
		}

		var desiredX, desiredY, desiredZ float64
		resp := respDefault

		pdx := f.x - predX
		pdy := f.y - predY
		pdz := f.z - predZ
		if pdx*pdx+pdy*pdy+pdz*pdz < 72.25 {
			// Urutan tepat: d = pos-pred; d.y += 1.2; normalize(d)*5.
			pdy += 1.2
			length := math.Sqrt(pdx*pdx + pdy*pdy + pdz*pdz)
			if length >= 1e-9 {
				desiredX = pdx / length * kecepatanPredator
				desiredY = pdy / length * kecepatanPredator
				desiredZ = pdz / length * kecepatanPredator
			}
			resp = respPredator
		} else if bestIdx >= 0 {
			p := &s.pellet[bestIdx]
			dx := p.x - f.x
			dy := p.y - f.y
			dz := p.z - f.z
			length := math.Sqrt(dx*dx + dy*dy + dz*dz)
			if length >= 1e-9 {
				desiredX = dx / length * kecepatanPellet
				desiredY = dy / length * kecepatanPellet
				desiredZ = dz / length * kecepatanPellet
			}
		}
		// else desired tetap 0.

		// Dinding: margin 3 dari batas (x ±38, z ±23), atas/bawah eksplisit di tugas.
		if f.x < -35 {
			desiredX += (-35 - f.x) * 2
		}
		if f.x > 35 {
			desiredX -= (f.x - 35) * 2
		}
		if f.z < -20 {
			desiredZ += (-20 - f.z) * 2
		}
		if f.z > 20 {
			desiredZ -= (f.z - 20) * 2
		}
		if f.y < 2.5 {
			desiredY += (2.5 - f.y) * 2.6
		}
		if f.y > 22.5 {
			desiredY -= (f.y - 22.5) * 2.6
		}

		faktor := 1 - math.Exp(-resp*dt)
		f.vx += (desiredX - f.vx) * faktor
		f.vy += (desiredY - f.vy) * faktor
		f.vz += (desiredZ - f.vz) * faktor

		f.x += f.vx * dt
		f.y += f.vy * dt
		f.z += f.vz * dt

		// Clamp ke tangki margin 0.8: x ±37.2, z ±22.2, y [2.3, 23.7].
		if f.x < -37.2 {
			f.x = -37.2
		} else if f.x > 37.2 {
			f.x = 37.2
		}
		if f.z < -22.2 {
			f.z = -22.2
		} else if f.z > 22.2 {
			f.z = 22.2
		}
		if f.y < 2.3 {
			f.y = 2.3
		} else if f.y > 23.7 {
			f.y = 23.7
		}
	}
}

func (s *sim) run(n int) {
	for step := 0; step < n; step++ {
		s.step(step)
	}
}

// checksum: jumlah semua komponen pos setelah dibulatkan ke 3 desimal per komponen.
func (s *sim) checksum() float64 {
	total := 0.0
	for i := range s.ikan {
		f := &s.ikan[i]
		total += math.Round(f.x*1000) / 1000
		total += math.Round(f.y*1000) / 1000
		total += math.Round(f.z*1000) / 1000
	}
	return total
}

func main() {
	s := newSim()
	awal := time.Now()
	s.run(jumlahStep)
	elapsedMs := time.Since(awal).Milliseconds()
	fmt.Printf("steps=%d checksum=%.3f elapsedMs=%d\n", jumlahStep, s.checksum(), elapsedMs)
}
