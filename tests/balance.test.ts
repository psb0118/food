import { describe, expect, it } from "vitest";
import {
  INGREDIENTS,
  createInitialState,
  runBusinessDay,
  setAutoOrderRule,
  openSecondBranch,
  establishHeadquarters,
  upgradeLogistics,
  type BusinessState,
} from "../src/simulation";

function enableDefaultAutoOrders(state: BusinessState): BusinessState {
  let s = state;
  for (const ing of INGREDIENTS) s = setAutoOrderRule(s, ing.id, { enabled: true });
  return s;
}

describe("late-game balance", () => {
  it("keeps a default restaurant profitable and stockout-free for 60 days", () => {
    let state = createInitialState("restaurant");
    state = { ...state, cash: 50_000 };
    state = enableDefaultAutoOrders(state);

    let minDailyRevenue = Infinity;
    let totalExpired = 0;
    let totalRevenue = 0;
    for (let i = 0; i < 60 && state.closedOn === null; i++) {
      state = runBusinessDay(state);
      const report = state.history[0];
      totalRevenue += report.revenue;
      totalExpired += report.expiredCost;
      minDailyRevenue = Math.min(minDailyRevenue, report.revenue);
    }

    expect(state.closedOn).toBeNull();
    expect(minDailyRevenue).toBeGreaterThan(0);
    expect(totalRevenue).toBeGreaterThan(0);
    expect(totalExpired).toBeLessThan(totalRevenue * 0.05);
    expect(state.cash).toBeGreaterThan(50_000);
  });

  it("keeps an expanded business stable for 60 days", () => {
    let state = createInitialState("restaurant");
    state = { ...state, cash: 200_000, reputation: 70, brandReviewCount: 12 };
    const second = openSecondBranch(state, "downtown");
    if (second.opened && second.state) state = second.state;
    const hq = establishHeadquarters(state);
    if (hq.established) state = hq.state;
    let up = upgradeLogistics(state);
    if (up.upgraded) state = up.state;
    up = upgradeLogistics(state);
    if (up.upgraded) state = up.state;
    state = enableDefaultAutoOrders(state);

    let minCash = state.cash;
    for (let i = 0; i < 60 && state.closedOn === null; i++) {
      state = runBusinessDay(state);
      minCash = Math.min(minCash, state.cash);
    }
    expect(state.closedOn).toBeNull();
    expect(minCash).toBeGreaterThan(0);
  });
});