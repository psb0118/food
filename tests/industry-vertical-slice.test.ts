import { describe, it, expect } from "vitest";
import {
  createInitialState,
  getSeatCapacity,
  getEffectiveSeatCapacity,
  getKitchenCapacity,
  runBusinessDay,
} from "../src/simulation";

describe("cafe vertical slice distinct operations", () => {
  it("cafe has effectively unlimited kitchen capacity (instant serve)", () => {
    const cafe = createInitialState("cafe");
    expect(getKitchenCapacity(cafe)).toBeGreaterThanOrEqual(1000);
  });

  it("cafe effective seat capacity includes takeout throughput", () => {
    const cafe = createInitialState("cafe");
    expect(getEffectiveSeatCapacity(cafe)).toBeGreaterThan(getSeatCapacity(cafe));
  });

  it("restaurant has no takeout bonus", () => {
    const restaurant = createInitialState("restaurant");
    expect(getEffectiveSeatCapacity(restaurant)).toBe(getSeatCapacity(restaurant));
  });

  it("cafe day report is not kitchen-limited", () => {
    const cafe = createInitialState("cafe");
    const next = runBusinessDay(cafe);
    const report = next.history[0];
    expect(report.kitchenLimited).toBe(false);
  });
});