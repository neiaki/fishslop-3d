// Benchmark steering ikan identik Go/TS (bench/go-sim/main.go, bench/ts-sim/sim.ts):
// 42 ikan, 160 pellet tetap, 1 predator melingkar, 20000 step dt=1/60.
// Urutan operasi ditulis sama persis agar checksum bisa dibandingkan antar bahasa.
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <time.h>

#define JUMLAH_IKAN 42
#define JUMLAH_PELLET 160
#define JUMLAH_STEP 20000
#define DT (1.0 / 60.0)
#define RESP_DEFAULT 2.6 // mengikuti pola default di Fish.ts (jalur non-predator)
#define RESP_PREDATOR 6.0
#define KECEPATAN_PELLET 2.6
#define KECEPATAN_PREDATOR 5.0

typedef struct {
    double x, y, z;
    double vx, vy, vz;
} Ikan;

typedef struct {
    double x, y, z;
} Pellet;

// LCG: state = state*1664525 + 1013904223 (wrap uint32), rand = state / 2^32.
static uint32_t lcgState;

static double nextRand(void) {
    lcgState = lcgState * 1664525u + 1013904223u;
    return (double)lcgState / 4294967296.0;
}

static Ikan ikan[JUMLAH_IKAN];
static Pellet pellet[JUMLAH_PELLET];

// Inisialisasi ikan lalu pellet berurutan dari LCG yang sama, vel awal 0.
static void buatSim(void) {
    lcgState = 12345;
    for (int i = 0; i < JUMLAH_IKAN; i++) {
        ikan[i].x = -38 + nextRand() * 76;
        ikan[i].y = 1 + nextRand() * 24;
        ikan[i].z = -23 + nextRand() * 46;
        ikan[i].vx = 0;
        ikan[i].vy = 0;
        ikan[i].vz = 0;
    }
    for (int i = 0; i < JUMLAH_PELLET; i++) {
        pellet[i].x = -38 + nextRand() * 76;
        pellet[i].y = 1 + nextRand() * 24;
        pellet[i].z = -23 + nextRand() * 46;
    }
}

static void step(int stepIdx) {
    double angle = stepIdx * 0.01;
    double predX = 30 * cos(angle);
    double predY = 10 + 3 * sin(angle * 2);
    double predZ = 12 * sin(angle);

    for (int i = 0; i < JUMLAH_IKAN; i++) {
        Ikan *f = &ikan[i];

        // Pellet terdekat (jarak kuadrat dari pos).
        int bestIdx = -1;
        double bestDistSq = INFINITY;
        for (int j = 0; j < JUMLAH_PELLET; j++) {
            double dx = pellet[j].x - f->x;
            double dy = pellet[j].y - f->y;
            double dz = pellet[j].z - f->z;
            double dsq = dx * dx + dy * dy + dz * dz;
            if (dsq < bestDistSq) {
                bestDistSq = dsq;
                bestIdx = j;
            }
        }

        double desiredX = 0, desiredY = 0, desiredZ = 0;
        double resp = RESP_DEFAULT;

        double pdx = f->x - predX;
        double pdy = f->y - predY;
        double pdz = f->z - predZ;
        if (pdx * pdx + pdy * pdy + pdz * pdz < 72.25) {
            // Urutan tepat: d = pos-pred; d.y += 1.2; normalize(d)*5.
            pdy += 1.2;
            double length = sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
            if (length >= 1e-9) {
                desiredX = pdx / length * KECEPATAN_PREDATOR;
                desiredY = pdy / length * KECEPATAN_PREDATOR;
                desiredZ = pdz / length * KECEPATAN_PREDATOR;
            }
            resp = RESP_PREDATOR;
        } else if (bestIdx >= 0) {
            double dx = pellet[bestIdx].x - f->x;
            double dy = pellet[bestIdx].y - f->y;
            double dz = pellet[bestIdx].z - f->z;
            double length = sqrt(dx * dx + dy * dy + dz * dz);
            if (length >= 1e-9) {
                desiredX = dx / length * KECEPATAN_PELLET;
                desiredY = dy / length * KECEPATAN_PELLET;
                desiredZ = dz / length * KECEPATAN_PELLET;
            }
        }
        // else desired tetap 0.

        // Dinding: margin 3 dari batas (x ±38, z ±23), atas/bawah eksplisit di tugas.
        if (f->x < -35) desiredX += (-35 - f->x) * 2;
        if (f->x > 35) desiredX -= (f->x - 35) * 2;
        if (f->z < -20) desiredZ += (-20 - f->z) * 2;
        if (f->z > 20) desiredZ -= (f->z - 20) * 2;
        if (f->y < 2.5) desiredY += (2.5 - f->y) * 2.6;
        if (f->y > 22.5) desiredY -= (f->y - 22.5) * 2.6;

        double faktor = 1 - exp(-resp * DT);
        f->vx += (desiredX - f->vx) * faktor;
        f->vy += (desiredY - f->vy) * faktor;
        f->vz += (desiredZ - f->vz) * faktor;

        f->x += f->vx * DT;
        f->y += f->vy * DT;
        f->z += f->vz * DT;

        // Clamp ke tangki margin 0.8: x ±37.2, z ±22.2, y [2.3, 23.7].
        if (f->x < -37.2) f->x = -37.2;
        else if (f->x > 37.2) f->x = 37.2;
        if (f->z < -22.2) f->z = -22.2;
        else if (f->z > 22.2) f->z = 22.2;
        if (f->y < 2.3) f->y = 2.3;
        else if (f->y > 23.7) f->y = 23.7;
    }
}

// checksum: jumlah semua komponen pos setelah dibulatkan ke 3 desimal per komponen.
static double checksum(void) {
    double total = 0;
    for (int i = 0; i < JUMLAH_IKAN; i++) {
        total += round(ikan[i].x * 1000) / 1000;
        total += round(ikan[i].y * 1000) / 1000;
        total += round(ikan[i].z * 1000) / 1000;
    }
    return total;
}

int main(void) {
    buatSim();
    struct timespec awal, akhir;
    clock_gettime(CLOCK_MONOTONIC, &awal);
    for (int s = 0; s < JUMLAH_STEP; s++) {
        step(s);
    }
    clock_gettime(CLOCK_MONOTONIC, &akhir);
    long long elapsedMs =
        (long long)(akhir.tv_sec - awal.tv_sec) * 1000 +
        (akhir.tv_nsec - awal.tv_nsec) / 1000000;
    printf("steps=%d checksum=%.3f elapsedMs=%lld\n",
           JUMLAH_STEP, checksum(), elapsedMs);
    return 0;
}
