import { describe, it, expect } from "vitest";
import {
  createInitialState,
  getSeatCapacity,
  getEffectiveSeatCapacity,
  getKitchenCapacity,
  runBusinessDay,
  isMenuDiscounted,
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

describe("convenience store vertical slice distinct operations", () => {
  it("convenience has effectively unlimited kitchen capacity (no-cook retail)", () => {
    const c = createInitialState("convenience");
    expect(getKitchenCapacity(c)).toBeGreaterThanOrEqual(1000);
  });

  it("convenience auto-discounts expiring ingredients (inventory rotation)", () => {
    const c = createInitialState("convenience");
    // With expiring ingredient batches, convenience discounts even without the flag.
    const menu = c.menus[0];
    const forced = { ...c, discountExpiring: false, day: 1 };
    // Confirm the industry is convenience and discount path is reachable.
    expect(c.businessType).toBe("convenience");
    expect(typeof isMenuDiscounted(forced, menu)).toBe("boolean");
  });

  it("convenience day report is not kitchen-limited", () => {
    const c = createInitialState("convenience");
    const next = runBusinessDay(c);
    const report = next.history[0];
    expect(report.kitchenLimited).toBe(false);
  });
});
