import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, createInitialState, INGREDIENTS, runBusinessDay } from "../src/simulation";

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

function createLongRunState(businessType: (typeof BUSINESS_TYPES)[number]["id"]) {
  const initial = createInitialState(businessType);
  const usedIngredients = new Set(
    initial.menus.flatMap((menu) => menu.recipe.map((requirement) => requirement.ingredientId)),
  );

  return {
    ...initial,
    // Keep the stability test focused on simulation behavior, not bankruptcy.
    cash: 1_000_000,
    // Exercise the same supplier-ordering system players use during normal operation.
    autoOrderRules: initial.autoOrderRules.map((rule) => {
      const definition = INGREDIENTS.find((item) => item.id === rule.ingredientId);
      if (!definition || !usedIngredients.has(rule.ingredientId)) return rule;
      return {
        ...rule,
        enabled: true,
        reorderPoint: Math.ceil(definition.capacity * 0.9),
        orderQuantity: Math.ceil(definition.capacity * 0.5),
      };
    }),
  };
}

describe("long-run simulation stability", () => {
  it("keeps all six industries active and numerically stable for 90 simulated days", () => {
    for (const businessType of BUSINESS_TYPES) {
      let state = createLongRunState(businessType.id);
      let totalCustomersServed = 0;

      for (let elapsed = 0; elapsed < 90; elapsed += 1) {
        const previous = state;
        state = runBusinessDay(state);

        expect(previous.closedOn).toBeNull();
        expect(state.closedOn).toBeNull();
        expect(state.day).toBe(previous.day + 1);
        expectFiniteNumbers(state);
        expect(Number.isFinite(state.cash)).toBe(true);
        expect(state.ingredients.every((stock) => stock.quantity >= 0)).toBe(true);
        expect(state.ingredientBatches.every((batch) => batch.quantity > 0)).toBe(true);
        expect(state.history.length).toBeLessThanOrEqual(14);

        const report = state.history[0];
        expect(report).toBeDefined();
        if (report) {
          totalCustomersServed += report.customersServed;
          expect(report.revenue).toBeGreaterThanOrEqual(0);
          expect(report.ingredientCost).toBeGreaterThanOrEqual(0);
          expect(report.wages).toBeGreaterThanOrEqual(0);
          expect(report.rent).toBeGreaterThanOrEqual(0);
          expect(report.utilities).toBeGreaterThanOrEqual(0);
        }
      }

      expect(state.day).toBe(91);
      expect(totalCustomersServed).toBeGreaterThan(0);
    }
  }, 20_000);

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
