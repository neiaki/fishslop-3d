// Benchmark steering ikan identik Go/TS (bench/go-sim/main.go, bench/ts-sim/sim.ts):
// 42 ikan, 160 pellet tetap, 1 predator melingkar, 20000 step dt=1/60.
// Urutan operasi ditulis sama persis agar checksum bisa dibandingkan antar bahasa.
// Bedanya dari versi C hanya wadah datanya (std::vector) dan <cmath>/<chrono>.
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <vector>

namespace {

constexpr int JUMLAH_IKAN = 42;
constexpr int JUMLAH_PELLET = 160;
constexpr int JUMLAH_STEP = 20000;
constexpr double DT = 1.0 / 60.0;
constexpr double RESP_DEFAULT = 2.6; // mengikuti pola default di Fish.ts (jalur non-predator)
constexpr double RESP_PREDATOR = 6.0;
constexpr double KECEPATAN_PELLET = 2.6;
constexpr double KECEPATAN_PREDATOR = 5.0;

struct Ikan {
    double x = 0, y = 0, z = 0;
    double vx = 0, vy = 0, vz = 0;
};

struct Pellet {
    double x = 0, y = 0, z = 0;
};

// LCG: state = state*1664525 + 1013904223 (wrap uint32), rand = state / 2^32.
struct Lcg {
    uint32_t state = 12345;
    double next() {
        state = state * 1664525u + 1013904223u;
        return static_cast<double>(state) / 4294967296.0;
    }
};

struct Sim {
    std::vector<Ikan> ikan;
    std::vector<Pellet> pellet;

    // Inisialisasi ikan lalu pellet berurutan dari LCG yang sama, vel awal 0.
    explicit Sim() : ikan(JUMLAH_IKAN), pellet(JUMLAH_PELLET) {
        Lcg lcg;
        for (auto &f : ikan) {
            f.x = -38 + lcg.next() * 76;
            f.y = 1 + lcg.next() * 24;
            f.z = -23 + lcg.next() * 46;
        }
        for (auto &p : pellet) {
            p.x = -38 + lcg.next() * 76;
            p.y = 1 + lcg.next() * 24;
            p.z = -23 + lcg.next() * 46;
        }
    }

    void step(int stepIdx) {
        double angle = stepIdx * 0.01;
        double predX = 30 * std::cos(angle);
        double predY = 10 + 3 * std::sin(angle * 2);
        double predZ = 12 * std::sin(angle);

        for (auto &f : ikan) {
            // Pellet terdekat (jarak kuadrat dari pos).
            int bestIdx = -1;
            double bestDistSq = std::numeric_limits<double>::infinity();
            for (int j = 0; j < static_cast<int>(pellet.size()); j++) {
                const Pellet &p = pellet[j];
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
                double length = std::sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
                if (length >= 1e-9) {
                    desiredX = pdx / length * KECEPATAN_PREDATOR;
                    desiredY = pdy / length * KECEPATAN_PREDATOR;
                    desiredZ = pdz / length * KECEPATAN_PREDATOR;
                }
                resp = RESP_PREDATOR;
            } else if (bestIdx >= 0) {
                const Pellet &p = pellet[bestIdx];
                double dx = p.x - f.x;
                double dy = p.y - f.y;
                double dz = p.z - f.z;
                double length = std::sqrt(dx * dx + dy * dy + dz * dz);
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

            double faktor = 1 - std::exp(-resp * DT);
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
    double checksum() const {
        double total = 0;
        for (const auto &f : ikan) {
            total += std::round(f.x * 1000) / 1000;
            total += std::round(f.y * 1000) / 1000;
            total += std::round(f.z * 1000) / 1000;
        }
        return total;
    }
};

} // namespace

int main() {
    Sim sim;
    auto awal = std::chrono::steady_clock::now();
    for (int s = 0; s < JUMLAH_STEP; s++) {
        sim.step(s);
    }
    auto akhir = std::chrono::steady_clock::now();
    long long elapsedMs =
        std::chrono::duration_cast<std::chrono::milliseconds>(akhir - awal).count();
    std::printf("steps=%d checksum=%.3f elapsedMs=%lld\n",
                JUMLAH_STEP, sim.checksum(), elapsedMs);
    return 0;
}
