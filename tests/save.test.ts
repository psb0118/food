import { describe, expect, it } from "vitest";
import {
  INGREDIENTS,
  createInitialState,
  openSecondBranch,
  placeSupplierOrder,
  runBusinessDay,
  type BusinessState,
} from "../src/simulation";
import {
  SAVE_BACKUP_KEY,
  SAVE_BACKUP_LIMIT,
  SAVE_SLOT_IDS,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  backupRawSave,
  clearSave,
  clearSlotSave,
  getSlotStorageKey,
  listBackupSaves,
  loadBackupSave,
  loadSave,
  loadSlotSave,
  migrateSaveData,
  parseSave,
  saveToSlot,
  serializeSave,
  writeSave,
  type SaveStorage,
} from "../src/save";

class MemoryStorage implements SaveStorage {
  readonly values = new Map<string, string>();
  failReads = false;
  failWrites = false;

  getItem(key: string): string | null {
    if (this.failReads) throw new Error("read blocked");
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error("write blocked");
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("save data", () => {
  it("serializes and parses a game state", () => {
    const savedAt = "2026-12-19T01:00:00.000Z";
    const state = runBusinessDay(createInitialState("cafe"));
    const parsed = parseSave(serializeSave(state, savedAt));

    expect(parsed).toEqual({ ok: true, state, savedAt });
  });

  it("keeps a second branch through a save roundtrip", () => {
    const restaurant = createInitialState("restaurant");
    const secondBranch: BusinessState = {
      ...createInitialState("restaurant"),
      businessName: "두 번째 매장",
      districtId: "university",
      day: 4,
    };
    const state: BusinessState = {
      ...restaurant,
      day: 9,
      cash: 12345,
      secondBranch,
    };

    const parsed = parseSave(serializeSave(state, "2026-12-19T01:00:00.000Z"));

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.secondBranch).toEqual(secondBranch);
      expect(parsed.state.cash).toBe(12345);
    }
  });

  it("writes, loads, and clears a save in storage", () => {
    const storage = new MemoryStorage();
    const state = runBusinessDay(createInitialState("restaurant"));
    const savedAt = "2026-12-19T02:30:00.000Z";

    expect(writeSave(storage, state, savedAt)).toEqual({ ok: true, savedAt });
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const envelope = JSON.parse(raw ?? "{}") as Record<string, unknown>;
    expect(envelope.version).toBe(SAVE_VERSION);
    expect(envelope.savedAt).toBe(savedAt);
    expect(loadSave(storage)).toEqual({ ok: true, state, savedAt });

    expect(clearSave(storage)).toBe(true);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(loadSave(storage)).toMatchObject({ ok: false, reason: "empty" });
  });

  it("rejects empty, broken, and invalid save data", () => {
    const state = createInitialState("restaurant");
    const supplierOrder = placeSupplierOrder(state, "rice", 1).order;
    expect(supplierOrder).not.toBeNull();
    expect(parseSave(null)).toMatchObject({ ok: false, reason: "empty" });
    expect(parseSave("   ")).toMatchObject({ ok: false, reason: "empty" });
    expect(parseSave("{not json")).toMatchObject({ ok: false, reason: "invalid" });
    expect(parseSave("[]")).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      parseSave(JSON.stringify({ version: SAVE_VERSION, savedAt: "2026-12-19T01:00:00.000Z" })),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: { ...state, businessType: "unknown" },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: { ...state, day: 0 },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: { ...state, history: "broken" },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: { ...state, cashShortageDays: -1 },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: { ...state, closedOn: 0 },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: {
            ...state,
            ingredients: state.ingredients.map((item, index) =>
              index === 0 ? { ...item, quantity: -1 } : item,
            ),
          },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: {
            ...state,
            ingredientBatches: [{ ...state.ingredientBatches[0], quantity: -1 }],
          },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      parseSave(
        JSON.stringify({
          version: SAVE_VERSION,
          savedAt: "2026-12-19T01:00:00.000Z",
          state: {
            ...state,
            menus: state.menus.map((menu, index) =>
              index === 0
                ? { ...menu, recipe: [{ ...menu.recipe[0], quantity: -1 }] }
                : menu,
            ),
          },
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    if (supplierOrder) {
      expect(
        parseSave(
          JSON.stringify({
            version: SAVE_VERSION,
            savedAt: "2026-12-19T01:00:00.000Z",
            state: {
              ...state,
              supplierOrders: [{ ...supplierOrder, quantity: -1 }],
            },
          }),
        ),
      ).toMatchObject({ ok: false, reason: "invalid" });
    }
  });

  it("migrates version 1 saves with cash risk defaults", () => {
    const state = createInitialState("restaurant");
    const legacyState: Record<string, unknown> = { ...state };
    delete legacyState.cashShortageDays;
    delete legacyState.closedOn;
    const legacyBranch: Record<string, unknown> = { ...createInitialState("restaurant") };
    delete legacyBranch.cashShortageDays;
    delete legacyBranch.closedOn;
    legacyState.secondBranch = legacyBranch;

    const parsed = parseSave(
      JSON.stringify({
        version: 1,
        savedAt: "2026-12-19T01:00:00.000Z",
        state: legacyState,
      }),
    );

    expect(SAVE_VERSION).toBe(9);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.cashShortageDays).toBe(0);
      expect(parsed.state.closedOn).toBeNull();
      expect(parsed.state.yesterdaySettings).toBeNull();
      expect(parsed.state.secondBranch?.cashShortageDays).toBe(0);
      expect(parsed.state.secondBranch?.closedOn).toBeNull();
      expect(parsed.state.secondBranch?.yesterdaySettings).toBeNull();
    }
  });

  it("migrates version 2 saves with empty yesterday settings", () => {
    const state = createInitialState("restaurant");
    const legacyState: Record<string, unknown> = { ...state };
    delete legacyState.yesterdaySettings;
    const legacyBranch: Record<string, unknown> = { ...createInitialState("restaurant") };
    delete legacyBranch.yesterdaySettings;
    legacyState.secondBranch = legacyBranch;

    const parsed = parseSave(
      JSON.stringify({
        version: 2,
        savedAt: "2026-12-19T01:00:00.000Z",
        state: legacyState,
      }),
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.yesterdaySettings).toBeNull();
      expect(parsed.state.secondBranch?.yesterdaySettings).toBeNull();
    }
  });

  it("migrates version 3 saves by adding second store tax to cumulative tax", () => {
    const state = createInitialState("restaurant");
    const branch = createInitialState("restaurant");
    const legacyState: Record<string, unknown> = {
      ...state,
      finance: { ...state.finance, totalTaxPaid: 42.5 },
      secondBranch: {
        ...branch,
        finance: { ...branch.finance, totalTaxPaid: 17.25 },
      },
    };

    const parsed = parseSave(
      JSON.stringify({
        version: 3,
        savedAt: "2026-12-19T01:00:00.000Z",
        state: legacyState,
      }),
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.finance.totalTaxPaid).toBeCloseTo(59.75, 5);
      expect(parsed.state.secondBranch?.finance.totalTaxPaid).toBeCloseTo(17.25, 5);
      const savedAgain = parseSave(serializeSave(parsed.state));
      expect(savedAgain.ok).toBe(true);
      if (savedAgain.ok) {
        expect(savedAgain.state.finance.totalTaxPaid).toBeCloseTo(59.75, 5);
      }
    }
  });

  it("migrates version 4 saves by adding second store cash flow to branch-day reports", () => {
    const opened = openSecondBranch(createInitialState("restaurant"), "station").state;
    const state = runBusinessDay(opened);
    const report = state.history[0];
    const branchReport = state.secondBranch?.history[0];
    if (!report || !branchReport) throw new Error("missing branch-day report");
    const branchCashFlow = branchReport.operatingCashFlow;
    const legacyState: BusinessState = {
      ...state,
      history: [
        {
          ...report,
          operatingCashFlow: Math.round((report.operatingCashFlow - branchCashFlow) * 100) / 100,
          netCashFlow: Math.round((report.netCashFlow - branchCashFlow) * 100) / 100,
        },
        ...state.history.slice(1),
      ],
    };

    const parsed = parseSave(
      JSON.stringify({
        version: 4,
        savedAt: "2026-12-19T01:00:00.000Z",
        state: legacyState,
      }),
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.history[0]?.operatingCashFlow).toBeCloseTo(report.operatingCashFlow, 5);
      expect(parsed.state.history[0]?.netCashFlow).toBeCloseTo(report.netCashFlow, 5);
      const savedAgain = parseSave(serializeSave(parsed.state));
      expect(savedAgain.ok).toBe(true);
      if (savedAgain.ok) {
        expect(savedAgain.state.history[0]?.operatingCashFlow).toBeCloseTo(report.operatingCashFlow, 5);
        expect(savedAgain.state.history[0]?.netCashFlow).toBeCloseTo(report.netCashFlow, 5);
      }
    }
  });

  it("migrates version 5 saves by reconstructing cumulative chain totals and new fields", () => {
    const base = runBusinessDay(openSecondBranch(createInitialState("restaurant"), "station").state);
    const[migratedBase, legacyBranch] = (() => {
      const stripReport = (report: Record<string, unknown>): Record<string, unknown> => {
        const copy = { ...report };
        delete copy.hqDiscountSaved;
        delete copy.logisticsCost;
        delete copy.eventCost;
        delete copy.supplyChainEvent;
        return copy;
      };
      const branch = base.secondBranch;
      if (!branch) throw new Error("missing branch");
      return [
        base.history.map((report) => stripReport(report as unknown as Record<string, unknown>)),
        {
          ...branch,
          history: branch.history.map((report) =>
            stripReport(report as unknown as Record<string, unknown>),
          ),
        },
      ];
    })();
    const legacyMain: Record<string, unknown> = {
      ...base,
      headquarters: { established: true, logisticsLevel: 2 },
      history: migratedBase,
      secondBranch: legacyBranch,
    };
    delete legacyMain.companyTotals;
    delete legacyMain.extraBranches;
    delete legacyMain.supplierContractId;
    delete legacyMain.hqWarehouse;
    delete legacyMain.hqAutoManage;
    delete legacyMain.lastSupplyChainEvent;

    const parsed = parseSave(
      JSON.stringify({
        version: 5,
        savedAt: "2026-12-19T01:00:00.000Z",
        state: legacyMain,
      }),
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const mainReport = base.history[0];
    const branchReport = base.secondBranch?.history[0];
    if (!mainReport || !branchReport) throw new Error("missing reports");
    const dailyCost = 50;
    const discountRate = 0.15;
    const estimate = (cost: number): number => Math.round(((cost * discountRate) / (1 - discountRate)) * 100) / 100;
    const mainCost = mainReport.ingredientCost + mainReport.expiredCost;
    const branchCost = branchReport.ingredientCost + branchReport.expiredCost;
    expect(parsed.state.companyTotals).toEqual({
      totalRevenue: Math.round((base.totalRevenue + (base.secondBranch?.totalRevenue ?? 0)) * 100) / 100,
      totalNetProfit: Math.round((base.totalNetProfit + (base.secondBranch?.totalNetProfit ?? 0)) * 100) / 100,
      totalIngredientCost: Math.round((mainCost + branchCost) * 100) / 100,
      totalExpiredCost: Math.round((mainReport.expiredCost + branchReport.expiredCost) * 100) / 100,
      hqDiscountSaved: Math.round((estimate(mainCost) + estimate(branchCost)) * 100) / 100,
      logisticsCost: dailyCost * base.history.length,
      eventCost: 0,
    });
    expect(parsed.state.history[0]?.hqDiscountSaved).toBeCloseTo(estimate(mainCost), 5);
    expect(parsed.state.history[0]?.logisticsCost).toBe(dailyCost);
    expect(parsed.state.history[0]?.eventCost).toBe(0);
    expect(parsed.state.history[0]?.supplyChainEvent).toBeNull();
    expect(parsed.state.extraBranches).toEqual([]);
    expect(parsed.state.supplierContractId).toBeNull();
    expect(parsed.state.hqWarehouse).toHaveLength(INGREDIENTS.length);
    expect(parsed.state.hqAutoManage).toBe(false);
    expect(parsed.state.lastSupplyChainEvent).toBeNull();
    const savedAgain = parseSave(serializeSave(parsed.state));
    expect(savedAgain.ok).toBe(true);
  });

  it("keeps existing chain totals and explicit historical fields during migration", () => {
    const ran = runBusinessDay(createInitialState("restaurant"));
    const report = ran.history[0];
    if (!report) throw new Error("missing report");
    const explicitEvent = {
      id: "delay-5",
      day: 5,
      title: "공급망 지연",
      detail: "납품이 늦어졌어요.",
      mitigated: false,
      cost: 300,
    };
    const legacyState = {
      ...ran,
      companyTotals: undefined,
      history: [{ ...report, hqDiscountSaved: 12.34, logisticsCost: 5.6, eventCost: 300, supplyChainEvent: explicitEvent }],
    };
    const parsed = parseSave(
      JSON.stringify({ version: 5, savedAt: "2026-12-19T01:00:00.000Z", state: legacyState }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.companyTotals?.hqDiscountSaved).toBe(12.34);
      expect(parsed.state.companyTotals?.logisticsCost).toBe(5.6);
      expect(parsed.state.companyTotals?.eventCost).toBe(300);
      expect(parsed.state.history[0]?.supplyChainEvent).toEqual(explicitEvent);
    }
    const keptTotals = {
      ...ran,
      companyTotals: {
        totalRevenue: 111,
        totalNetProfit: 22,
        totalIngredientCost: 33,
        totalExpiredCost: 4,
        hqDiscountSaved: 5,
        logisticsCost: 6,
        eventCost: 7,
      },
    };
    const kept = parseSave(
      JSON.stringify({ version: 5, savedAt: "2026-12-19T01:00:00.000Z", state: keptTotals }),
    );
    expect(kept.ok).toBe(true);
    if (kept.ok) expect(kept.state.companyTotals).toEqual(keptTotals.companyTotals);
  });

  it("migrates version 7 saves with per-store chain rule defaults", () => {
    const opened = openSecondBranch(createInitialState("restaurant"), "station").state;
    const legacyBranch: Record<string, unknown> = { ...opened.secondBranch };
    delete legacyBranch.chainStoreRules;
    delete legacyBranch.chainTransferBudget;
    const legacyState: Record<string, unknown> = {
      ...opened,
      secondBranch: legacyBranch,
    };
    delete legacyState.chainStoreRules;
    delete legacyState.chainTransferBudget;

    const parsed = parseSave(
      JSON.stringify({ version: 7, savedAt: "2026-12-19T01:00:00.000Z", state: legacyState }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.chainStoreRules).toEqual([
        { orderThreshold: 100, transferPriority: "normal" },
        { orderThreshold: 100, transferPriority: "normal" },
      ]);
      expect(parsed.state.chainTransferBudget).toBe(0);
      expect(parsed.state.secondBranch?.chainStoreRules).toEqual([
        { orderThreshold: 100, transferPriority: "normal" },
      ]);
      expect(parsed.state.secondBranch?.chainTransferBudget).toBe(0);
      expect(parseSave(serializeSave(parsed.state)).ok).toBe(true);
    }
  });

  it("migrates version 8 saves by updating default auto-order reorder points", () => {
    const opened = openSecondBranch(createInitialState("restaurant"), "station").state;
    const oldReorder = (id: string) => {
      const cap = INGREDIENTS.find((item) => item.id === id)!.capacity;
      return Math.min(cap, Math.max(10, Math.round((cap * 0.15) / 5) * 5));
    };
    const newReorder = (id: string) => {
      const cap = INGREDIENTS.find((item) => item.id === id)!.capacity;
      return Math.min(cap, Math.max(20, Math.round((cap * 0.75) / 5) * 5));
    };
    const legacyState: Record<string, unknown> = {
      ...opened,
      autoOrderRules: opened.autoOrderRules.map((rule) => ({
        ...rule,
        reorderPoint: oldReorder(rule.ingredientId),
      })),
      secondBranch: opened.secondBranch
        ? {
            ...opened.secondBranch,
            autoOrderRules: opened.secondBranch.autoOrderRules.map((rule) => ({
              ...rule,
              reorderPoint: oldReorder(rule.ingredientId),
            })),
          }
        : null,
    };

    const parsed = parseSave(
      JSON.stringify({ version: 8, savedAt: "2026-12-19T01:00:00.000Z", state: legacyState }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      for (const rule of parsed.state.autoOrderRules) {
        expect(rule.reorderPoint).toBe(newReorder(rule.ingredientId));
      }
      for (const rule of parsed.state.secondBranch?.autoOrderRules ?? []) {
        expect(rule.reorderPoint).toBe(newReorder(rule.ingredientId));
      }
      // customized values are preserved
      const customized = {
        ...legacyState,
        autoOrderRules: (legacyState.autoOrderRules as Array<Record<string, unknown>>).map(
          (rule, index) => (index === 0 ? { ...rule, reorderPoint: 999 } : rule),
        ),
      };
      const parsedCustom = parseSave(
        JSON.stringify({ version: 8, savedAt: "2026-12-19T01:00:00.000Z", state: customized }),
      );
      expect(parsedCustom.ok).toBe(true);
      if (parsedCustom.ok) {
        expect(parsedCustom.state.autoOrderRules[0].reorderPoint).toBe(999);
      }
      expect(parseSave(serializeSave(parsed.state)).ok).toBe(true);
    }
  });

  it("migrates version 6 saves with chain logistics defaults", () => {
    const state = runBusinessDay(createInitialState("restaurant"));
    const legacyState: Record<string, unknown> = { ...state };
    delete legacyState.chainLogisticsAuto;
    delete legacyState.warehouseSupplierOrders;
    legacyState.history = state.history.map((report) => {
      const copy = { ...report } as Record<string, unknown>;
      delete copy.chainLogistics;
      return copy;
    });
    const parsed = parseSave(
      JSON.stringify({ version: 6, savedAt: "2026-12-19T01:00:00.000Z", state: legacyState }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.chainLogisticsAuto).toBe(false);
      expect(parsed.state.warehouseSupplierOrders).toEqual([]);
      expect(parsed.state.history[0]?.chainLogistics).toBeNull();
      expect(parseSave(serializeSave(parsed.state)).ok).toBe(true);
    }
  });

  it("rejects invalid new chain fields and report fields", () => {
    const state = runBusinessDay(createInitialState("restaurant"));
    const report = state.history[0];
    const branch = createInitialState("restaurant");
    if (!report) throw new Error("missing report");
    const invalidStates: unknown[] = [
      { ...state, extraBranches: "broken" },
      { ...state, extraBranches: [branch, branch, branch] },
      { ...state, extraBranches: [branch], secondBranch: null },
      { ...state, supplierContractId: "unknown-supplier" },
      { ...state, hqWarehouse: [{ id: "rice", quantity: 1 }] },
      { ...state, hqWarehouse: state.hqWarehouse?.map((item, index) => (index === 0 ? { ...item, quantity: -1 } : item)) },
      { ...state, hqWarehouse: state.hqWarehouse?.map((item, index) => (index === 1 ? { ...item, id: "rice" } : item)) },
      { ...state, hqAutoManage: "yes" },
      { ...state, companyTotals: { ...state.companyTotals, totalIngredientCost: -1 } },
      { ...state, companyTotals: { ...state.companyTotals, logisticsCost: "50" } },
      { ...state, lastSupplyChainEvent: { id: "broken" } },
      { ...state, history: [{ ...report, hqDiscountSaved: -1 }] },
      { ...state, history: [{ ...report, logisticsCost: "50" }] },
      { ...state, history: [{ ...report, supplyChainEvent: { id: "broken" } }] },
      { ...state, chainLogisticsAuto: "yes" },
      { ...state, chainStoreRules: "broken" },
      { ...state, chainStoreRules: [] },
      { ...state, chainStoreRules: [{ orderThreshold: 40, transferPriority: "normal" }] },
      { ...state, chainStoreRules: [{ orderThreshold: 100, transferPriority: "urgent" }] },
      { ...state, chainTransferBudget: -1 },
      { ...state, chainTransferBudget: "500" },
      { ...state, chainTransferBudget: 999_999 },
      { ...state, warehouseSupplierOrders: "broken" },
      { ...state, warehouseSupplierOrders: [{ id: "broken" }] },
      {
        ...state,
        history: [
          {
            ...report,
            chainLogistics: {
              transfers: [{ storeIndex: -1, storeName: "본점", ingredientId: "rice", quantity: 1 }],
              orders: [],
              received: [],
              totalTransferred: 1,
              totalOrderCost: 0,
            },
          },
        ],
      },
      {
        ...state,
        history: [
          {
            ...report,
            chainLogistics: {
              transfers: [],
              orders: [{ supplierId: "unknown", ingredientId: "rice", quantity: 1, unitPrice: 1, cost: 1, baseArrivesOn: 1, delayDays: 0, arrivesOn: 1 }],
              received: [],
              totalTransferred: 0,
              totalOrderCost: 1,
            },
          },
        ],
      },
    ];
    for (const stateValue of invalidStates) {
      expect(
        parseSave(
          JSON.stringify({ version: SAVE_VERSION, savedAt: "2026-12-19T01:00:00.000Z", state: stateValue }),
        ),
      ).toMatchObject({ ok: false, reason: "invalid" });
    }
    const storage = new MemoryStorage();
    expect(writeSave(storage, { ...state, hqAutoManage: "yes" as unknown as boolean })).toMatchObject({
      ok: false,
    });
  });

  it("reports saves made by a newer version separately", () => {
    const state = createInitialState("restaurant");
    const parsed = parseSave(
      JSON.stringify({
        version: SAVE_VERSION + 1,
        savedAt: "2026-12-19T01:00:00.000Z",
        state,
      }),
    );

    expect(parsed).toMatchObject({ ok: false, reason: "newer-version" });
  });

  it("runs version migrations in order until the target version", () => {
    const state = createInitialState("restaurant");
    const raw = {
      version: 1,
      savedAt: "2026-12-19T01:00:00.000Z",
      state: { ...state, cash: 100 },
    };
    const migrations = {
      1: (data: Record<string, unknown>) => ({
        ...data,
        version: 2,
        state: { ...(data.state as Record<string, unknown>), cash: 200 },
      }),
      2: (data: Record<string, unknown>) => ({
        ...data,
        version: 3,
        state: { ...(data.state as Record<string, unknown>), cash: 300 },
      }),
    };

    const migrated = migrateSaveData(raw, 3, migrations);

    expect(migrated?.version).toBe(3);
    expect((migrated?.state as Record<string, unknown>).cash).toBe(300);
    expect(raw.state.cash).toBe(100);
  });

  it("rejects broken or missing migration steps", () => {
    const raw = {
      version: 1,
      savedAt: "2026-12-19T01:00:00.000Z",
      state: createInitialState("restaurant"),
    };

    expect(migrateSaveData(raw, 2, {})).toBeNull();
    expect(
      migrateSaveData(raw, 2, {
        1: (data) => ({ ...data, version: 1 }),
      }),
    ).toBeNull();
    expect(
      migrateSaveData(raw, 2, {
        1: (data) => ({ ...data, version: 3 }),
      }),
    ).toBeNull();
    expect(migrateSaveData({ ...raw, version: 3 }, 2, {})).toBeNull();
  });

  it("saves, overwrites, loads, and clears separate manual slots", () => {
    const storage = new MemoryStorage();
    const stateA = runBusinessDay(createInitialState("restaurant"));
    const stateB = runBusinessDay(createInitialState("cafe"));
    const savedAtA = "2026-12-19T03:00:00.000Z";
    const savedAtB = "2026-12-19T04:00:00.000Z";
    expect(SAVE_SLOT_IDS).toEqual([1, 2, 3]);
    expect(saveToSlot(storage, 1, stateA, savedAtA)).toEqual({ ok: true, savedAt: savedAtA });
    expect(saveToSlot(storage, 2, stateB, savedAtB)).toEqual({ ok: true, savedAt: savedAtB });
    expect(storage.getItem(getSlotStorageKey(1))).not.toBeNull();
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(loadSlotSave(storage, 1)).toEqual({ ok: true, state: stateA, savedAt: savedAtA });
    expect(loadSlotSave(storage, 2)).toEqual({ ok: true, state: stateB, savedAt: savedAtB });
    expect(loadSlotSave(storage, 3)).toMatchObject({ ok: false, reason: "empty" });
    expect(saveToSlot(storage, 1, stateB).ok).toBe(true);
    const overwritten = loadSlotSave(storage, 1);
    expect(overwritten.ok).toBe(true);
    if (overwritten.ok) expect(overwritten.state.businessType).toBe("cafe");
    expect(clearSlotSave(storage, 1)).toBe(true);
    expect(loadSlotSave(storage, 1)).toMatchObject({ ok: false, reason: "empty" });
    expect(loadSlotSave(storage, 2).ok).toBe(true);
    expect(saveToSlot(storage, 2, { ...stateB, day: 0 })).toMatchObject({ ok: false });
  });

  it("backups up legacy saves before migration and restores them", () => {
    const storage = new MemoryStorage();
    const state = runBusinessDay(createInitialState("restaurant"));
    const legacyEnvelope = {
      ...(JSON.parse(serializeSave(state, "2026-12-19T05:00:00.000Z")) as Record<string, unknown>),
      version: SAVE_VERSION - 1,
    };
    const legacyRaw = JSON.stringify(legacyEnvelope);
    storage.setItem(SAVE_STORAGE_KEY, legacyRaw);
    const loaded = loadSave(storage);
    expect(loaded.ok).toBe(true);
    const initialBackups = listBackupSaves(storage);
    expect(initialBackups).toHaveLength(1);
    expect(initialBackups[0]).toMatchObject({ raw: legacyRaw, reason: "업데이트 전 자동 백업" });
    const backup = loadBackupSave(storage);
    expect(backup.ok).toBe(true);
    if (backup.ok) expect(backup.state).toEqual(state);

    const newerState = runBusinessDay(createInitialState("cafe"));
    expect(writeSave(storage, newerState, "2026-12-19T06:00:00.000Z").ok).toBe(true);
    const loadedNewer = loadSave(storage);
    expect(loadedNewer.ok).toBe(true);
    expect(listBackupSaves(storage)).toHaveLength(1);
    expect(listBackupSaves(storage)[0]?.raw).toBe(legacyRaw);

    const slotLegacyRaw = JSON.stringify({
      ...legacyEnvelope,
      savedAt: "2026-12-19T05:30:00.000Z",
      state: { ...state, cash: 999 },
    });
    storage.setItem(getSlotStorageKey(2), slotLegacyRaw);
    const slotLoaded = loadSlotSave(storage, 2);
    expect(slotLoaded.ok).toBe(true);
    const slotBackups = listBackupSaves(storage);
    expect(slotBackups).toHaveLength(2);
    expect(slotBackups[0]?.raw).toBe(slotLegacyRaw);
    expect(loadBackupSave(storage).ok).toBe(true);

    const brokenStorage = new MemoryStorage();
    brokenStorage.setItem(SAVE_STORAGE_KEY, "{broken");
    expect(loadSave(brokenStorage)).toMatchObject({ ok: false, reason: "invalid" });
    expect(brokenStorage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(listBackupSaves(brokenStorage)).toHaveLength(0);
  });

  it("keeps the three most recent backups with date, reason, and preview by id", () => {
    const storage = new MemoryStorage();
    const makeRaw = (type: "restaurant" | "cafe", savedAt: string, cash: number): string =>
      serializeSave({ ...runBusinessDay(createInitialState(type)), cash }, savedAt);
    const rawA = makeRaw("restaurant", "2026-12-19T01:00:00.000Z", 1000);
    const rawB = makeRaw("cafe", "2026-12-19T02:00:00.000Z", 2000);
    const rawC = makeRaw("restaurant", "2026-12-19T03:00:00.000Z", 3000);
    const rawD = makeRaw("cafe", "2026-12-19T04:00:00.000Z", 4000);
    expect(SAVE_BACKUP_LIMIT).toBe(3);
    expect(
      backupRawSave(storage, rawA, { reason: "업데이트 전 자동 백업", backedUpAt: "2026-12-19T05:00:00.000Z" }),
    ).toBe(true);
    expect(
      backupRawSave(storage, rawB, { reason: "구버전 세이브 가져오기", backedUpAt: "2026-12-19T06:00:00.000Z" }),
    ).toBe(true);
    expect(
      backupRawSave(storage, rawC, { reason: "업데이트 전 자동 백업", backedUpAt: "2026-12-19T07:00:00.000Z" }),
    ).toBe(true);
    expect(
      backupRawSave(storage, rawD, { reason: "세이브 가져오기", backedUpAt: "2026-12-19T08:00:00.000Z" }),
    ).toBe(true);

    const list = listBackupSaves(storage);
    expect(list).toHaveLength(3);
    expect(list.map((entry) => entry.reason)).toEqual([
      "세이브 가져오기",
      "업데이트 전 자동 백업",
      "구버전 세이브 가져오기",
    ]);
    expect(list.map((entry) => entry.backedUpAt)).toEqual([
      "2026-12-19T08:00:00.000Z",
      "2026-12-19T07:00:00.000Z",
      "2026-12-19T06:00:00.000Z",
    ]);
    expect(list[0]?.savedAt).toBe("2026-12-19T04:00:00.000Z");
    expect(list.every((entry) => entry.raw !== rawA)).toBe(true);
    const preview = loadBackupSave(storage, list[1]?.id);
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.state.cash).toBe(3000);
    expect(loadBackupSave(storage, "missing")).toMatchObject({ ok: false, reason: "empty" });

    expect(
      backupRawSave(storage, rawC, { reason: "다시 백업", backedUpAt: "2026-12-19T09:00:00.000Z" }),
    ).toBe(true);
    const refreshed = listBackupSaves(storage);
    expect(refreshed).toHaveLength(3);
    expect(refreshed[0]?.raw).toBe(rawC);
    expect(refreshed[0]?.reason).toBe("다시 백업");
    expect(refreshed.filter((entry) => entry.raw === rawC)).toHaveLength(1);
  });

  it("reads a legacy single backup and keeps it when adding history", () => {
    const storage = new MemoryStorage();
    const makeRaw = (type: "restaurant" | "cafe", savedAt: string, cash: number): string =>
      serializeSave({ ...runBusinessDay(createInitialState(type)), cash }, savedAt);
    const legacyRaw = makeRaw("restaurant", "2026-12-18T01:00:00.000Z", 1234);
    storage.setItem(SAVE_BACKUP_KEY, legacyRaw);
    const initial = listBackupSaves(storage);
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({
      reason: "업데이트 전 자동 백업",
      savedAt: "2026-12-18T01:00:00.000Z",
      backedUpAt: "2026-12-18T01:00:00.000Z",
      raw: legacyRaw,
    });
    expect(loadBackupSave(storage, initial[0]?.id)).toMatchObject({
      ok: true,
      savedAt: "2026-12-18T01:00:00.000Z",
    });

    const newerRaw = makeRaw("cafe", "2026-12-19T01:00:00.000Z", 2345);
    expect(
      backupRawSave(storage, newerRaw, {
        reason: "구버전 세이브 가져오기",
        backedUpAt: "2026-12-19T02:00:00.000Z",
      }),
    ).toBe(true);
    const list = listBackupSaves(storage);
    expect(list).toHaveLength(2);
    expect(list[0]?.raw).toBe(newerRaw);
    expect(list[1]?.raw).toBe(legacyRaw);
    expect(list[1]?.reason).toBe("업데이트 전 자동 백업");
  });

  it("handles storage read and write failures safely", () => {
    const storage = new MemoryStorage();
    const state = createInitialState("restaurant");
    storage.failReads = true;
    expect(loadSave(storage)).toMatchObject({ ok: false, reason: "unreadable" });

    storage.failReads = false;
    storage.failWrites = true;
    expect(writeSave(storage, state)).toMatchObject({ ok: false });
    expect(saveToSlot(storage, 1, state)).toMatchObject({ ok: false });
    storage.failWrites = false;
    storage.failReads = true;
    expect(loadSlotSave(storage, 1)).toMatchObject({ ok: false, reason: "unreadable" });
    expect(loadBackupSave(storage)).toMatchObject({ ok: false, reason: "unreadable" });
  });
});
