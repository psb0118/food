import { describe, it, expect } from "vitest";
import {
  createInitialState,
  getSeatCapacity,
  getEffectiveSeatCapacity,
  getKitchenCapacity,
  getServiceCapacity,
  runBusinessDay,
  isMenuDiscounted,
} from "../src/simulation";

describe("cafe vertical slice distinct operations", () => {
  it("cafe has effectively unlimited kitchen capacity (instant serve)", () => {
    const cafe = createInitialState("cafe");
    expect(getKitchenCapacity(cafe)).toBeGreaterThanOrEqual(1000);
  });

  it("cafe effective seat capacity includes takeout throughput beyond seats", () => {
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
    // Mark a batch as expiring soon even with the manual flag off.
    const expiringBatches = c.ingredientBatches.map((batch, index) =>
      index === 0 ? { ...batch, expiresOn: c.day } : batch,
    );
    const withExpiry = { ...c, discountExpiring: false, ingredientBatches: expiringBatches };
    const menu = c.menus[0];
    expect(isMenuDiscounted(withExpiry, menu)).toBe(true);
    // A restaurant with the same setup does not auto-discount.
    const r = createInitialState("restaurant");
    const rExpiry = { ...r, discountExpiring: false, ingredientBatches: expiringBatches };
    // restaurant uses same batches but is not convenience; auto-discount off => false
    expect(isMenuDiscounted(rExpiry, r.menus[0])).toBe(false);
  });

  it("convenience day report is not kitchen-limited", () => {
    const c = createInitialState("convenience");
    const next = runBusinessDay(c);
    const report = next.history[0];
    expect(report.kitchenLimited).toBe(false);
  });
});

describe("mart vertical slice distinct operations", () => {
  it("mart has effectively unlimited kitchen capacity (no-cook retail)", () => {
    const m = createInitialState("mart");
    expect(getKitchenCapacity(m)).toBeGreaterThanOrEqual(1000);
  });

  it("mart has high self-checkout throughput", () => {
    const m = createInitialState("mart");
    const c = createInitialState("convenience");
    expect(getServiceCapacity(m)).toBeGreaterThan(getServiceCapacity(c));
  });

  it("mart day report is not kitchen-limited", () => {
    const m = createInitialState("mart");
    const next = runBusinessDay(m);
    const report = next.history[0];
    expect(report.kitchenLimited).toBe(false);
  });
});

describe("hotel vertical slice distinct operations", () => {
  it("hotel has effectively unlimited kitchen capacity (no-cook service)", () => {
    const h = createInitialState("hotel");
    expect(getKitchenCapacity(h)).toBeGreaterThanOrEqual(1000);
  });

  it("hotel rooms are the bottleneck (service capacity exceeds seats)", () => {
    const h = createInitialState("hotel");
    expect(getServiceCapacity(h)).toBeGreaterThan(getSeatCapacity(h));
  });

  it("hotel has no takeout throughput", () => {
    const h = createInitialState("hotel");
    expect(getEffectiveSeatCapacity(h)).toBe(getSeatCapacity(h));
  });

  it("hotel day report is not kitchen-limited", () => {
    const h = createInitialState("hotel");
    const next = runBusinessDay(h);
    const report = next.history[0];
    expect(report.kitchenLimited).toBe(false);
  });
});

describe("factory vertical slice distinct operations", () => {
  it("factory has long production cook times", () => {
    const f = createInitialState("factory");
    expect(Math.max(...f.menus.map((m) => m.cookMinutes))).toBeGreaterThanOrEqual(15);
  });

  it("factory has few sales staff (service below kitchen)", () => {
    const f = createInitialState("factory");
    expect(getServiceCapacity(f)).toBeLessThan(getKitchenCapacity(f));
  });

  it("factory has no takeout throughput", () => {
    const f = createInitialState("factory");
    expect(getEffectiveSeatCapacity(f)).toBe(getSeatCapacity(f));
  });

  it("factory day report is produced (not errored)", () => {
    const f = createInitialState("factory");
    const next = runBusinessDay(f);
    const report = next.history[0];
    expect(report.customersServed).toBeGreaterThanOrEqual(0);
  });
});
