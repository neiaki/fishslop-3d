-- Benchmark steering ikan identik Go/TS (bench/go-sim/main.go, bench/ts-sim/sim.ts):
-- 42 ikan, 160 pellet tetap, 1 predator melingkar, 20000 step dt=1/60.
-- Urutan operasi ditulis sama persis agar checksum bisa dibandingkan antar bahasa.
-- Dijalankan dengan lua biasa (5.5.1): lua bench/lua-sim/sim.lua

local JUMLAH_IKAN = 42
local JUMLAH_PELLET = 160
local JUMLAH_STEP = 20000
local DT = 1 / 60
local RESP_DEFAULT = 2.6 -- mengikuti pola default di Fish.ts (jalur non-predator)
local RESP_PREDATOR = 6
local KECEPATAN_PELLET = 2.6
local KECEPATAN_PREDATOR = 5

-- Lokal supaya loop panas tidak membayar pencarian tabel math.* tiap akses.
local cos, sin, sqrt, exp, floor, abs =
    math.cos, math.sin, math.sqrt, math.exp, math.floor, math.abs

-- LCG: state = state*1664525 + 1013904223 (wrap uint32), rand = state / 2^32.
-- Produk maksimum < 2^53 maupun < 2^63, jadi eksak di Lua 5.5 (int64/double).
local lcgState = 12345
local function nextRand()
    lcgState = (lcgState * 1664525 + 1013904223) % 4294967296
    return lcgState / 4294967296
end

-- Inisialisasi ikan lalu pellet berurutan dari LCG yang sama, vel awal 0.
local function buatSim()
    lcgState = 12345
    local ikan, pellet = {}, {}
    for i = 1, JUMLAH_IKAN do
        ikan[i] = {
            x = -38 + nextRand() * 76,
            y = 1 + nextRand() * 24,
            z = -23 + nextRand() * 46,
            vx = 0, vy = 0, vz = 0,
        }
    end
    for i = 1, JUMLAH_PELLET do
        pellet[i] = {
            x = -38 + nextRand() * 76,
            y = 1 + nextRand() * 24,
            z = -23 + nextRand() * 46,
        }
    end
    return ikan, pellet
end

local ikan, pellet = buatSim()

local function step(stepIdx)
    local angle = stepIdx * 0.01
    local predX = 30 * cos(angle)
    local predY = 10 + 3 * sin(angle * 2)
    local predZ = 12 * sin(angle)

    for i = 1, JUMLAH_IKAN do
        local f = ikan[i]

        -- Pellet terdekat (jarak kuadrat dari pos).
        local bestIdx, bestDistSq = -1, math.huge
        for j = 1, JUMLAH_PELLET do
            local p = pellet[j]
            local dx = p.x - f.x
            local dy = p.y - f.y
            local dz = p.z - f.z
            local dsq = dx * dx + dy * dy + dz * dz
            if dsq < bestDistSq then
                bestDistSq = dsq
                bestIdx = j
            end
        end

        local desiredX, desiredY, desiredZ = 0, 0, 0
        local resp = RESP_DEFAULT

        local pdx = f.x - predX
        local pdy = f.y - predY
        local pdz = f.z - predZ
        if pdx * pdx + pdy * pdy + pdz * pdz < 72.25 then
            -- Urutan tepat: d = pos-pred; d.y += 1.2; normalize(d)*5.
            pdy = pdy + 1.2
            local length = sqrt(pdx * pdx + pdy * pdy + pdz * pdz)
            if length >= 1e-9 then
                desiredX = pdx / length * KECEPATAN_PREDATOR
                desiredY = pdy / length * KECEPATAN_PREDATOR
                desiredZ = pdz / length * KECEPATAN_PREDATOR
            end
            resp = RESP_PREDATOR
        elseif bestIdx >= 0 then
            local p = pellet[bestIdx]
            local dx = p.x - f.x
            local dy = p.y - f.y
            local dz = p.z - f.z
            local length = sqrt(dx * dx + dy * dy + dz * dz)
            if length >= 1e-9 then
                desiredX = dx / length * KECEPATAN_PELLET
                desiredY = dy / length * KECEPATAN_PELLET
                desiredZ = dz / length * KECEPATAN_PELLET
            end
        end
        -- else desired tetap 0.

        -- Dinding: margin 3 dari batas (x ±38, z ±23), atas/bawah eksplisit di tugas.
        if f.x < -35 then desiredX = desiredX + (-35 - f.x) * 2 end
        if f.x > 35 then desiredX = desiredX - (f.x - 35) * 2 end
        if f.z < -20 then desiredZ = desiredZ + (-20 - f.z) * 2 end
        if f.z > 20 then desiredZ = desiredZ - (f.z - 20) * 2 end
        if f.y < 2.5 then desiredY = desiredY + (2.5 - f.y) * 2.6 end
        if f.y > 22.5 then desiredY = desiredY - (f.y - 22.5) * 2.6 end

        local faktor = 1 - exp(-resp * DT)
        f.vx = f.vx + (desiredX - f.vx) * faktor
        f.vy = f.vy + (desiredY - f.vy) * faktor
        f.vz = f.vz + (desiredZ - f.vz) * faktor

        f.x = f.x + f.vx * DT
        f.y = f.y + f.vy * DT
        f.z = f.z + f.vz * DT

        -- Clamp ke tangki margin 0.8: x ±37.2, z ±22.2, y [2.3, 23.7].
        if f.x < -37.2 then f.x = -37.2
        elseif f.x > 37.2 then f.x = 37.2 end
        if f.z < -22.2 then f.z = -22.2
        elseif f.z > 22.2 then f.z = 22.2 end
        if f.y < 2.3 then f.y = 2.3
        elseif f.y > 23.7 then f.y = 23.7 end
    end
end

-- checksum: jumlah semua komponen pos setelah dibulatkan ke 3 desimal per komponen.
-- Pembulatan setengah menjauhi nol, sama seperti math.Round Go / round() C.
local function round3(v)
    local r = floor(abs(v * 1000) + 0.5) / 1000
    if v < 0 then return -r end
    return r
end

local function checksum()
    local total = 0
    for i = 1, JUMLAH_IKAN do
        local f = ikan[i]
        total = total + round3(f.x)
        total = total + round3(f.y)
        total = total + round3(f.z)
    end
    return total
end

-- os.clock() = waktu CPU proses; cukup untuk loop ini karena tidak ada I/O di dalamnya.
local awal = os.clock()
for s = 0, JUMLAH_STEP - 1 do
    step(s)
end
local elapsedMs = floor((os.clock() - awal) * 1000)
print(string.format("steps=%d checksum=%.3f elapsedMs=%d", JUMLAH_STEP, checksum(), elapsedMs))
