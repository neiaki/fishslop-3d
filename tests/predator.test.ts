import { describe, expect, test } from "bun:test";
import { Predator } from "../src/game/Predator";

// State machine Predator kini bisa dibangun headless (haloSprite diguard
// document-undefined), jadi damage/afterCatch/spawn dikunci dengan test
// seperti Fish — bukan hanya dibuktikan probe sekali jalan.

describe("Predator state machine", () => {
  test("damage 3x membunuh di Level 1, tembakan keempat ditolak", () => {
    const p = new Predator();
    p.spawn(1);
    expect(p.damage(1)).toBe(false);
    expect(p.damage(1)).toBe(false);
    expect(p.damage(1)).toBe(true);
    expect(p.state).toBe("dead");
    expect(p.damage(1)).toBe(false);
  });

  test("afterCatch membuat predator pergi (leave)", () => {
    const p = new Predator();
    p.spawn(1);
    p.afterCatch();
    expect(p.state).toBe("leave");
  });

  test("HP naik mengikuti level (Level 10 mati pada tembakan ke-6)", () => {
    const p = new Predator();
    p.spawn(10);
    let hits = 0;
    while (!p.damage(1) && hits < 20) hits++;
    expect(hits).toBe(5);
    expect(p.state).toBe("dead");
  });
});
