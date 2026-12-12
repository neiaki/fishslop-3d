// Benchmark steering ikan identik Go/TS (bench/go-sim/main.go, bench/ts-sim/sim.ts):
// 42 ikan, 160 pellet tetap, 1 predator melingkar, 20000 step dt=1/60.
// Urutan operasi ditulis sama persis agar checksum bisa dibandingkan antar bahasa.
// Dijalankan dengan source-file launcher: java bench/java-sim/Sim.java
public class Sim {
    private static final int JUMLAH_IKAN = 42;
    private static final int JUMLAH_PELLET = 160;
    private static final int JUMLAH_STEP = 20000;
    private static final double DT = 1.0 / 60.0;
    private static final double RESP_DEFAULT = 2.6; // mengikuti pola default di Fish.ts (jalur non-predator)
    private static final double RESP_PREDATOR = 6.0;
    private static final double KECEPATAN_PELLET = 2.6;
    private static final double KECEPATAN_PREDATOR = 5.0;

    private static final class Ikan {
        double x, y, z;
        double vx, vy, vz;
    }

    private static final class Pellet {
        double x, y, z;
    }

    // LCG: state = state*1664525 + 1013904223 (wrap uint32), rand = state / 2^32.
    // int Java meluap persis modulo 2^32 (terdefinisi), mask mengubah ke unsigned.
    private int lcgState = 12345;

    private double nextRand() {
        lcgState = lcgState * 1664525 + 1013904223;
        return (lcgState & 0xFFFFFFFFL) / 4294967296.0;
    }

    private final Ikan[] ikan = new Ikan[JUMLAH_IKAN];
    private final Pellet[] pellet = new Pellet[JUMLAH_PELLET];

    // Inisialisasi ikan lalu pellet berurutan dari LCG yang sama, vel awal 0.
    private Sim() {
        for (int i = 0; i < JUMLAH_IKAN; i++) {
            Ikan f = new Ikan();
            f.x = -38 + nextRand() * 76;
            f.y = 1 + nextRand() * 24;
            f.z = -23 + nextRand() * 46;
            ikan[i] = f;
        }
        for (int i = 0; i < JUMLAH_PELLET; i++) {
            Pellet p = new Pellet();
            p.x = -38 + nextRand() * 76;
            p.y = 1 + nextRand() * 24;
            p.z = -23 + nextRand() * 46;
            pellet[i] = p;
        }
    }

    private void step(int stepIdx) {
        double angle = stepIdx * 0.01;
        double predX = 30 * Math.cos(angle);
        double predY = 10 + 3 * Math.sin(angle * 2);
        double predZ = 12 * Math.sin(angle);

        for (int i = 0; i < JUMLAH_IKAN; i++) {
            Ikan f = ikan[i];

            // Pellet terdekat (jarak kuadrat dari pos).
            int bestIdx = -1;
            double bestDistSq = Double.POSITIVE_INFINITY;
            for (int j = 0; j < JUMLAH_PELLET; j++) {
                Pellet p = pellet[j];
                double dx = p.x - f.x;
                double dy = p.y - f.y;
                double dz = p.z - f.z;
                double dsq = dx * dx + dy * dy + dz * dz;
                if (dsq < bestDistSq) {
                    bestDistSq = dsq;
                    bestIdx = j;
                }
            }

            double desiredX = 0, desiredY = 0, desiredZ = 0;
            double resp = RESP_DEFAULT;

            double pdx = f.x - predX;
            double pdy = f.y - predY;
            double pdz = f.z - predZ;
            if (pdx * pdx + pdy * pdy + pdz * pdz < 72.25) {
                // Urutan tepat: d = pos-pred; d.y += 1.2; normalize(d)*5.
                pdy += 1.2;
                double length = Math.sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
                if (length >= 1e-9) {
                    desiredX = pdx / length * KECEPATAN_PREDATOR;
                    desiredY = pdy / length * KECEPATAN_PREDATOR;
                    desiredZ = pdz / length * KECEPATAN_PREDATOR;
                }
                resp = RESP_PREDATOR;
            } else if (bestIdx >= 0) {
                Pellet p = pellet[bestIdx];
                double dx = p.x - f.x;
                double dy = p.y - f.y;
                double dz = p.z - f.z;
                double length = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (length >= 1e-9) {
                    desiredX = dx / length * KECEPATAN_PELLET;
                    desiredY = dy / length * KECEPATAN_PELLET;
                    desiredZ = dz / length * KECEPATAN_PELLET;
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

            double faktor = 1 - Math.exp(-resp * DT);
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
    private double checksum() {
        double total = 0;
        for (int i = 0; i < JUMLAH_IKAN; i++) {
            Ikan f = ikan[i];
            total += Math.round(f.x * 1000) / 1000.0;
            total += Math.round(f.y * 1000) / 1000.0;
            total += Math.round(f.z * 1000) / 1000.0;
        }
        return total;
    }

    public static void main(String[] args) {
        Sim sim = new Sim();
        long awal = System.nanoTime();
        for (int s = 0; s < JUMLAH_STEP; s++) {
            sim.step(s);
        }
        long elapsedMs = (System.nanoTime() - awal) / 1_000_000;
        System.out.printf("steps=%d checksum=%.3f elapsedMs=%d%n", JUMLAH_STEP, sim.checksum(), elapsedMs);
    }
}
