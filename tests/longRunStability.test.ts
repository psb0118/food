import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, createInitialState, runBusinessDay } from "../src/simulation";

function expectFiniteNumbers(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value)).toBe(true);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) expectFiniteNumbers(item, seen);
    return;
  }
  for (const item of Object.values(value)) expectFiniteNumbers(item, seen);
}

describe("long-run simulation stability", () => {
  it("keeps all six industries numerically stable over 90 simulated days", () => {
    for (const businessType of BUSINESS_TYPES) {
      let state = createInitialState(businessType.id);

      for (let elapsed = 0; elapsed < 90; elapsed += 1) {
        const previous = state;
        state = runBusinessDay(state);

        if (previous.closedOn !== null) {
          expect(state).toBe(previous);
        } else {
          expect(state.day).toBe(previous.day + 1);
        }

        expectFiniteNumbers(state);
        expect(Number.isFinite(state.cash)).toBe(true);
        expect(state.ingredients.every((stock) => stock.quantity >= 0)).toBe(true);
        expect(state.ingredientBatches.every((batch) => batch.quantity > 0)).toBe(true);
        expect(state.history.length).toBeLessThanOrEqual(14);

        const report = state.history[0];
        if (report) {
          expect(report.revenue).toBeGreaterThanOrEqual(0);
          expect(report.ingredientCost).toBeGreaterThanOrEqual(0);
          expect(report.wages).toBeGreaterThanOrEqual(0);
          expect(report.rent).toBeGreaterThanOrEqual(0);
          expect(report.utilities).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it("does not mutate a business after it has closed", () => {
    const initial = createInitialState("restaurant");
    const closed = {
      ...initial,
      closedOn: initial.day,
      cashShortageDays: 3,
    };

    expect(runBusinessDay(closed)).toBe(closed);
  });
});
