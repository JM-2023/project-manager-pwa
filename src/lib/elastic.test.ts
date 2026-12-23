import { describe, expect, it } from "vitest";
import { ElasticBox, type Rect } from "./elastic";

const row = (i: number, pitch = 48, height = 44, width = 208): Rect => ({ left: 0, top: i * pitch, width, height });

/** Runs a trip at 120 fps and keeps every frame. */
function film(box: ElasticBox, max = 2): Rect[] {
  const frames = [box.rect()];
  for (let t = 0; t < max; t += 1 / 120) {
    const moving = box.advance(1 / 120);
    frames.push(box.rect());
    if (!moving) break;
  }
  return frames;
}
const bottom = (r: Rect) => r.top + r.height;

describe("ElasticBox", () => {
  it("stretches about 2.6 times over four tabs, passes by about 2px and settles quickly", () => {
    const box = new ElasticBox();
    box.place(row(0));
    box.go(row(4));
    const frames = film(box);
    const longest = Math.max(...frames.map((r) => r.height));
    expect(longest / 44).toBeGreaterThan(2.3);
    expect(longest / 44).toBeLessThan(2.9);
    const past = Math.max(...frames.map(bottom)) - bottom(row(4));
    expect(past).toBeGreaterThan(0.8);
    expect(past).toBeLessThan(3.5);
    // Within a pixel of home by half a second.
    expect(Math.abs(frames[60].top - row(4).top)).toBeLessThan(1);
    expect(frames[frames.length - 1]).toEqual(row(4));
  });

  it("thins while it is long, never below four fifths", () => {
    const box = new ElasticBox();
    box.place(row(0));
    box.go(row(4));
    const widths = film(box).map((r) => r.width);
    expect(Math.min(...widths)).toBeLessThan(208 * 0.9);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(208 * 0.8);
    expect(Math.max(...widths)).toBeLessThanOrEqual(208 * 1.04);
  });

  it("turns around from where it is, without a jump", () => {
    const box = new ElasticBox();
    box.place(row(0));
    box.go(row(4));
    for (let i = 0; i < 14; i++) box.advance(1 / 120);
    const before = box.rect();
    box.go(row(0));
    const after = box.rect();
    expect(after.top).toBeCloseTo(before.top, 5);
    expect(after.height).toBeCloseTo(before.height, 5);
    const frames = film(box);
    for (let i = 1; i < frames.length; i++) {
      expect(Math.abs(frames[i].top - frames[i - 1].top)).toBeLessThan(40);
      expect(Math.abs(bottom(frames[i]) - bottom(frames[i - 1]))).toBeLessThan(40);
    }
    expect(frames[frames.length - 1]).toEqual(row(0));
  });

  it("holds its stretch to the share it was given, however far it goes", () => {
    const box = new ElasticBox(0.5);
    const cell = (c: number, r: number): Rect => ({ left: c * 104, top: r * 108, width: 100, height: 104 });
    box.place(cell(0, 0));
    box.go(cell(6, 4));
    const frames = film(box);
    expect(Math.max(...frames.map((r) => r.width))).toBeLessThan(165);
    expect(Math.max(...frames.map((r) => r.height))).toBeLessThan(165);
    // It still overshoots by a couple of pixels, not by a share of the trip.
    expect(Math.max(...frames.map((r) => r.left + r.width)) - (6 * 104 + 100)).toBeLessThan(4);
  });

  it("grows into a taller item without thinning at the start", () => {
    const box = new ElasticBox();
    box.place({ left: 0, top: 0, width: 300, height: 90 });
    box.go({ left: 0, top: 90, width: 300, height: 60 });
    expect(box.rect()).toEqual({ left: 0, top: 0, width: 300, height: 90 });
    expect(film(box).pop()).toEqual({ left: 0, top: 90, width: 300, height: 60 });
  });
});
