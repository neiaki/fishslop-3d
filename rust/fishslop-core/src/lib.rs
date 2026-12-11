//! Inti AI ikan fishslop dalam Rust.
//!
//! Logika keputusan per ikan (cari pellet, kabur dari predator, berkeliaran,
//! soft-steering dinding) dihitung di sini secara batch per step; shell
//! TypeScript tetap menangani rendering, animasi, makan/tumbuh, dan ekonomi.
//! Fungsi intinya murni beroperasi pada slice `f32`, sehingga bisa ditest
//! native dengan `cargo test` tanpa browser/WASM.

/// Jumlah float per ikan pada buffer input:
/// [pos.x,pos.y,pos.z, head.x,head.y,head.z, wander.x,wander.y,wander.z, stage, base_speed]
pub const FISH_STRIDE: usize = 11;
/// Jumlah float per pellet pada buffer input: [x,y,z, active(0/1), baby_near(0/1)]
pub const FOOD_STRIDE: usize = 5;
/// Jumlah float per ikan pada buffer output: [desired_vx, desired_vy, desired_vz, responsiveness]
pub const OUT_STRIDE: usize = 4;

fn dist_sq(ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32) -> f32 {
    let dx = bx - ax;
    let dy = by - ay;
    let dz = bz - az;
    dx * dx + dy * dy + dz * dz
}

/// Keputusan AI satu step untuk semua ikan. Layout buffer didokumentasikan
/// pada konstanta STRIDE di atas; `pred` adalah posisi predator bila aktif.
pub fn compute_desired_into(
    fish: &[f32],
    foods: &[f32],
    pred: Option<[f32; 3]>,
    tank_half_x: f32,
    tank_half_z: f32,
    tank_height: f32,
    out: &mut [f32],
) {
    let n_fish = fish.len() / FISH_STRIDE;
    let n_food = foods.len() / FOOD_STRIDE;
    for i in 0..n_fish {
        let b = i * FISH_STRIDE;
        let px = fish[b];
        let py = fish[b + 1];
        let pz = fish[b + 2];
        let hx = fish[b + 3];
        let hy = fish[b + 4];
        let hz = fish[b + 5];
        let wx = fish[b + 6];
        let wy = fish[b + 7];
        let wz = fish[b + 8];
        let stage = fish[b + 9];
        let base_speed = fish[b + 10];

        let stage_speed = 0.85 + stage * 0.18;
        let speed = base_speed * stage_speed;
        let mut responsiveness: f32 = 2.6;
        let (mut dx, mut dy, mut dz): (f32, f32, f32);

        let pred_dist_sq = pred
            .map(|p| dist_sq(px, py, pz, p[0], p[1], p[2]))
            .unwrap_or(f32::INFINITY);

        if let Some(p) = pred.filter(|_| pred_dist_sq < 8.5 * 8.5) {
            // Kabur menjauhi predator, sedikit ke atas (sama dengan Fish.ts).
            dx = px - p[0];
            dy = py - p[1] + 1.2;
            dz = pz - p[2];
            let len = (dx * dx + dy * dy + dz * dz).sqrt();
            if len > 1e-6 {
                let s = base_speed * 1.6 * stage_speed / len;
                dx *= s;
                dy *= s;
                dz *= s;
            }
            responsiveness = 6.0;
        } else {
            // Cari pellet aktif terdekat dari posisi kepala (radius 13).
            let mut best: Option<usize> = None;
            let mut best_dist = 13.0 * 13.0;
            for j in 0..n_food {
                let fb = j * FOOD_STRIDE;
                if foods[fb + 3] < 0.5 {
                    continue;
                }
                // Ikan dewasa mengalah pada bayi yang sedang mendekati pellet.
                if stage >= 2.0 && foods[fb + 4] > 0.5 {
                    continue;
                }
                let d = dist_sq(hx, hy, hz, foods[fb], foods[fb + 1], foods[fb + 2]);
                if d < best_dist {
                    best_dist = d;
                    best = Some(j);
                }
            }
            if let Some(j) = best {
                let fb = j * FOOD_STRIDE;
                dx = foods[fb] - px;
                dy = foods[fb + 1] - py;
                dz = foods[fb + 2] - pz;
                let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                if dist > 1e-6 {
                    let seek = if dist < 1.6 {
                        0.55
                    } else if stage >= 2.0 {
                        0.7
                    } else {
                        1.0
                    };
                    let s = speed * seek / dist;
                    dx *= s;
                    dy *= s;
                    dz *= s;
                }
            } else {
                // Berkeliaran menuju wander target.
                dx = wx - px;
                dy = wy - py;
                dz = wz - pz;
                let len_sq = dx * dx + dy * dy + dz * dz;
                if len_sq > 0.001 {
                    let len = len_sq.sqrt();
                    let s = speed * 0.55 / len;
                    dx *= s;
                    dy *= s;
                    dz *= s;
                } else {
                    dx = 0.0;
                    dy = 0.0;
                    dz = 0.0;
                }
            }
        }

        // Soft steering menjauhi dinding (margin 3) — sama dengan Fish.ts.
        let m = 3.0f32;
        if px < -tank_half_x + m {
            dx += (m - (px + tank_half_x)) * speed * 0.9;
        }
        if px > tank_half_x - m {
            dx -= (m - (tank_half_x - px)) * speed * 0.9;
        }
        if pz < -tank_half_z + m {
            dz += (m - (pz + tank_half_z)) * speed * 0.9;
        }
        if pz > tank_half_z - m {
            dz -= (m - (tank_half_z - pz)) * speed * 0.9;
        }
        if py < 1.6 {
            dy += (1.6 - py) * speed;
        }
        if py > tank_height - 1.6 {
            dy -= (py - (tank_height - 1.6)) * speed;
        }

        let o = i * OUT_STRIDE;
        out[o] = dx;
        out[o + 1] = dy;
        out[o + 2] = dz;
        out[o + 3] = responsiveness;
    }
}

// ---------------------------------------------------------------------------
// ABI WASM mentah (tanpa wasm-bindgen): buffer dialokasikan sekali oleh JS
// lewat alloc_f32 dan dipakai ulang selamanya — tidak pernah di-free.
// ---------------------------------------------------------------------------

/// Alokasi buffer f32 yang tidak pernah dilepas (sengaja: dipakai seumur game).
#[no_mangle]
pub extern "C" fn alloc_f32(n: usize) -> *mut f32 {
    let mut v = std::vec![0.0f32; n];
    let ptr = v.as_mut_ptr();
    std::mem::forget(v);
    ptr
}

/// WAJIB dinaikkan bersama CORE_VERSION di RustCore.ts setiap kali layout
/// stride/kapasitas buffer berubah — loader menolak versi yang tidak cocok.
#[no_mangle]
pub extern "C" fn fishslop_core_version() -> i32 {
    1
}

/// Hitung desired velocity semua ikan. Lihat konstanta STRIDE untuk layout.
/// `pred_active` > 0.5 berarti predator aktif pada posisi yang diberikan.
#[allow(clippy::too_many_arguments)]
#[no_mangle]
pub extern "C" fn compute_fish_desired(
    fish_ptr: *const f32,
    food_ptr: *const f32,
    out_ptr: *mut f32,
    n_fish: i32,
    n_food: i32,
    pred_x: f32,
    pred_y: f32,
    pred_z: f32,
    pred_active: f32,
    tank_half_x: f32,
    tank_half_z: f32,
    tank_height: f32,
) {
    if fish_ptr.is_null() || food_ptr.is_null() || out_ptr.is_null() || n_fish <= 0 || n_food < 0 {
        return;
    }
    let n_fish_usize = n_fish as usize;
    let n_food_usize = n_food as usize;
    // SAFETY: pointer berasal dari alloc_f32 dengan panjang sesuai kontrak
    // (JS mengalokasikan n*STRIDE float dan tidak melepaskannya).
    let fish = unsafe { std::slice::from_raw_parts(fish_ptr, n_fish_usize * FISH_STRIDE) };
    let foods = unsafe { std::slice::from_raw_parts(food_ptr, n_food_usize * FOOD_STRIDE) };
    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr, n_fish_usize * OUT_STRIDE) };
    let pred = if pred_active > 0.5 {
        Some([pred_x, pred_y, pred_z])
    } else {
        None
    };
    compute_desired_into(fish, foods, pred, tank_half_x, tank_half_z, tank_height, out);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn satu_ikan(stage: f32, speed: f32, wander: [f32; 3]) -> std::vec::Vec<f32> {
        std::vec![
            0.0, 8.0, 0.0, // pos
            0.4, 8.0, 0.0, // head (pos + arah +X)
            wander[0], wander[1], wander[2], stage, speed,
        ]
    }

    #[test]
    fn kabur_dari_predator_di_kiri() {
        let fish = satu_ikan(0.0, 2.1, [10.0, 8.0, 0.0]);
        let out = &mut [0.0f32; OUT_STRIDE];
        compute_desired_into(&fish, &[], Some([-3.0, 8.0, 0.0]), 24.0, 15.0, 19.0, out);
        assert!(out[0] > 1.0, "desired x harus ke kanan menjauhi predator: {}", out[0]);
        assert_eq!(out[3], 6.0);
    }

    #[test]
    fn mengejar_pellet_terdekat() {
        let fish = satu_ikan(0.0, 2.1, [-10.0, 8.0, 0.0]);
        let foods = std::vec![2.0, 8.0, 0.0, 1.0, 0.0];
        let out = &mut [0.0f32; OUT_STRIDE];
        compute_desired_into(&fish, &foods, None, 24.0, 15.0, 19.0, out);
        assert!(out[0] > 0.5, "harus mengejar pellet di kanan: {}", out[0]);
        assert_eq!(out[3], 2.6);
    }

    #[test]
    fn dewasa_mengalah_ke_bayi() {
        // Ikan dewasa: pellet berflag bayi -> dilewati, menuju wander di kiri.
        let fish = satu_ikan(2.0, 2.1, [-10.0, 8.0, 0.0]);
        let foods = std::vec![2.0, 8.0, 0.0, 1.0, 1.0];
        let out = &mut [0.0f32; OUT_STRIDE];
        compute_desired_into(&fish, &foods, None, 24.0, 15.0, 19.0, out);
        assert!(out[0] < 0.0, "dewasa harus ke wander (-x), bukan pellet bayi: {}", out[0]);
    }

    #[test]
    fn tanpa_makanan_berkeliaran_ke_wander() {
        let fish = satu_ikan(0.0, 2.1, [0.0, 12.0, 5.0]);
        let out = &mut [0.0f32; OUT_STRIDE];
        compute_desired_into(&fish, &[], None, 24.0, 15.0, 19.0, out);
        assert!(out[1] > 0.3 && out[2] > 0.3, "desired harus menuju wander: {:?}", out);
    }

    #[test]
    fn soft_steering_di_dekat_dinding() {
        // Ikan menempel dinding kiri, wander pun ke kiri — dorongan dinding harus menang.
        let mut fish = satu_ikan(0.0, 2.1, [-24.0, 8.0, 0.0]);
        fish[0] = -23.0;
        fish[3] = -22.6;
        let out = &mut [0.0f32; OUT_STRIDE];
        compute_desired_into(&fish, &[], None, 24.0, 15.0, 19.0, out);
        assert!(out[0] > 0.0, "soft steering harus mendorong ke dalam: {}", out[0]);
    }
}
