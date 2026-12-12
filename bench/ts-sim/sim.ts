// Benchmark steering ikan identik Go (bench/go-sim/main.go):
// 42 ikan, 160 pellet tetap, 1 predator melingkar, 20000 step dt=1/60.
// Urutan operasi ditulis sama persis di kedua bahasa agar checksum bisa dibandingkan.

const JUMLAH_IKAN = 42;
const JUMLAH_PELLET = 160;
const JUMLAH_STEP = 20000;
const DT = 1 / 60;
const RESP_DEFAULT = 2.6; // mengikuti pola default di Fish.ts (jalur non-predator)
const RESP_PREDATOR = 6;
const KECEPATAN_PELLET = 2.6;
const KECEPATAN_PREDATOR = 5;

interface Ikan {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface Pellet {
  x: number;
  y: number;
  z: number;
}

// LCG: state = state*1664525 + 1013904223 (wrap uint32), rand = state / 2^32.
// Math.imul memberi perkalian uint32 eksak; >>> 0 menormalkan ke uint32.
let lcgState = 12345;
function nextRand(): number {
  lcgState = (Math.imul(lcgState, 1664525) + 1013904223) >>> 0;
  return lcgState / 4294967296;
}

function buatSim(): { ikan: Ikan[]; pellet: Pellet[] } {
  lcgState = 12345;
  const ikan: Ikan[] = [];
  const pellet: Pellet[] = [];
  // Inisialisasi ikan lalu pellet berurutan dari LCG yang sama, vel awal 0.
  for (let i = 0; i < JUMLAH_IKAN; i++) {
    ikan.push({
      x: -38 + nextRand() * 76,
      y: 1 + nextRand() * 24,
      z: -23 + nextRand() * 46,
      vx: 0,
      vy: 0,
      vz: 0,
    });
  }
  for (let i = 0; i < JUMLAH_PELLET; i++) {
    pellet.push({
      x: -38 + nextRand() * 76,
      y: 1 + nextRand() * 24,
      z: -23 + nextRand() * 46,
    });
  }
  return { ikan, pellet };
}

const sim = buatSim();

function step(step: number): void {
  const angle = step * 0.01;
  const predX = 30 * Math.cos(angle);
  const predY = 10 + 3 * Math.sin(angle * 2);
  const predZ = 12 * Math.sin(angle);

  for (const f of sim.ikan) {
    // Pellet terdekat (jarak kuadrat dari pos).
    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let j = 0; j < sim.pellet.length; j++) {
      const p = sim.pellet[j];
      const dx = p.x - f.x;
      const dy = p.y - f.y;
      const dz = p.z - f.z;
      const dsq = dx * dx + dy * dy + dz * dz;
      if (dsq < bestDistSq) {
        bestDistSq = dsq;
        bestIdx = j;
      }
    }

    let desiredX = 0;
    let desiredY = 0;
    let desiredZ = 0;
    let resp = RESP_DEFAULT;

    const pdx = f.x - predX;
    let pdy = f.y - predY;
    const pdz = f.z - predZ;
    if (pdx * pdx + pdy * pdy + pdz * pdz < 72.25) {
      // Urutan tepat: d = pos-pred; d.y += 1.2; normalize(d)*5.
      pdy += 1.2;
      const length = Math.sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
      if (length >= 1e-9) {
        desiredX = (pdx / length) * KECEPATAN_PREDATOR;
        desiredY = (pdy / length) * KECEPATAN_PREDATOR;
        desiredZ = (pdz / length) * KECEPATAN_PREDATOR;
      }
      resp = RESP_PREDATOR;
    } else if (bestIdx >= 0) {
      const p = sim.pellet[bestIdx];
      const dx = p.x - f.x;
      const dy = p.y - f.y;
      const dz = p.z - f.z;
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (length >= 1e-9) {
        desiredX = (dx / length) * KECEPATAN_PELLET;
        desiredY = (dy / length) * KECEPATAN_PELLET;
        desiredZ = (dz / length) * KECEPATAN_PELLET;
      }
    }
    // else desired tetap 0.

    // Dinding: margin 3 dari batas (x ±38, z ±23), atas/bawah eksplisit di tugas.
    if (f.x < -35) desiredX += (-35 - f.x) * 2;
    if (f.x > 35) desiredX -= (f.x - 35) * 2;
    if (f.z < -20) desiredZ += (-20 - f.z) * 2;
    if (f.z > 20) desiredZ -= (f.z - 20) * 2;
    if (f.y < 2.5) desiredY += (2.5 - f.y) * 2.6;
    if (f.y > 22.5) desiredY -= (f.y - 22.5) * 2.6;

    const faktor = 1 - Math.exp(-resp * DT);
    f.vx += (desiredX - f.vx) * faktor;
    f.vy += (desiredY - f.vy) * faktor;
    f.vz += (desiredZ - f.vz) * faktor;

    f.x += f.vx * DT;
    f.y += f.vy * DT;
    f.z += f.vz * DT;

    // Clamp ke tangki margin 0.8: x ±37.2, z ±22.2, y [2.3, 23.7].
    if (f.x < -37.2) f.x = -37.2;
    else if (f.x > 37.2) f.x = 37.2;
    if (f.z < -22.2) f.z = -22.2;
    else if (f.z > 22.2) f.z = 22.2;
    if (f.y < 2.3) f.y = 2.3;
    else if (f.y > 23.7) f.y = 23.7;
  }
}

// checksum: jumlah semua komponen pos setelah dibulatkan ke 3 desimal per komponen.
function checksum(): number {
  let total = 0;
  for (const f of sim.ikan) {
    total += Math.round(f.x * 1000) / 1000;
    total += Math.round(f.y * 1000) / 1000;
    total += Math.round(f.z * 1000) / 1000;
  }
  return total;
}

const awal = performance.now();
for (let s = 0; s < JUMLAH_STEP; s++) {
  step(s);
}
const elapsedMs = Math.floor(performance.now() - awal);
console.log(`steps=${JUMLAH_STEP} checksum=${checksum().toFixed(3)} elapsedMs=${elapsedMs}`);
