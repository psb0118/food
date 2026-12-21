import {
  BUSINESS_TYPES,
  CHAIN_LOGISTICS_POLICY,
  DISTRICTS,
  INGREDIENTS,
  LOGISTICS_LEVELS,
  MARKET_REGIONS,
  SUPPLIERS,
  type BusinessState,
} from "./simulation";

export const SAVE_STORAGE_KEY = "everworld-business-save";
export const SAVE_BACKUP_KEY = "everworld-business-save-backup";
export const SAVE_BACKUP_HISTORY_KEY = "everworld-business-save-backups";
export const SAVE_BACKUP_LIMIT = 3;
export const SAVE_BACKUP_DEFAULT_REASON = "업데이트 전 자동 백업";
export const SAVE_SLOT_IDS = [1, 2, 3] as const;
export type SaveSlotId = (typeof SAVE_SLOT_IDS)[number];
export const SAVE_SLOT_PREFIX = "everworld-business-save-slot-";
export const SAVE_VERSION = 9;

export interface SaveEnvelope {
  version: number;
  savedAt: string;
  state: BusinessState;
}

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type SaveMigration = (data: Record<string, unknown>) => Record<string, unknown>;

export type SaveLoadResult =
  | { ok: true; state: BusinessState; savedAt: string }
  | { ok: false; reason: "empty" | "invalid" | "newer-version" | "unreadable"; message: string };

export type SaveWriteResult =
  | { ok: true; savedAt: string }
  | { ok: false; message: string };

export interface SaveBackupEntry {
  id: string;
  backedUpAt: string;
  savedAt: string;
  reason: string;
  raw: string;
}

export interface SaveBackupOptions {
  reason?: string;
  backedUpAt?: string;
}

function addCashRiskFields(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const next: Record<string, unknown> = {
    ...state,
    cashShortageDays:
      typeof state.cashShortageDays === "number" &&
      Number.isInteger(state.cashShortageDays) &&
      state.cashShortageDays >= 0
        ? state.cashShortageDays
        : 0,
    closedOn:
      state.closedOn === null ||
      (typeof state.closedOn === "number" &&
        Number.isInteger(state.closedOn) &&
        state.closedOn >= 1)
        ? state.closedOn
        : null,
  };
  if (isRecord(state.secondBranch)) next.secondBranch = addCashRiskFields(state.secondBranch);
  return next;
}

function addYesterdaySettings(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const next: Record<string, unknown> = {
    ...state,
    yesterdaySettings: state.yesterdaySettings ?? null,
  };
  if (isRecord(state.secondBranch)) next.secondBranch = addYesterdaySettings(state.secondBranch);
  return next;
}

function addBranchTaxToFinance(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const finance = state.finance;
  const branch = state.secondBranch;
  if (!isRecord(finance) || !isRecord(branch)) return state;
  const branchFinance = branch.finance;
  if (!isRecord(branchFinance)) return state;
  const totalTaxPaid = finance.totalTaxPaid;
  const branchTotalTaxPaid = branchFinance.totalTaxPaid;
  if (!isFiniteNumber(totalTaxPaid) || !isFiniteNumber(branchTotalTaxPaid) || branchTotalTaxPaid <= 0) {
    return state;
  }
  return {
    ...state,
    finance: {
      ...finance,
      totalTaxPaid: Math.round((totalTaxPaid + branchTotalTaxPaid) * 100) / 100,
    },
  };
}

function addBranchCashFlowToHistory(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const history = state.history;
  const branch = state.secondBranch;
  if (!Array.isArray(history)) return state;
  const branchHistory = isRecord(branch) && Array.isArray(branch.history) ? branch.history : [];
  const branchCashByDay = new Map<number, number>();
  for (const report of branchHistory) {
    if (isRecord(report) && isFiniteNumber(report.day) && isFiniteNumber(report.operatingCashFlow)) {
      branchCashByDay.set(report.day, report.operatingCashFlow);
    }
  }
  let changed = false;
  const nextHistory = history.map((entry) => {
    if (
      !isRecord(entry) ||
      !Array.isArray(entry.branchResults) ||
      entry.branchResults.length === 0 ||
      !isFiniteNumber(entry.day) ||
      !isFiniteNumber(entry.operatingCashFlow) ||
      !isFiniteNumber(entry.netCashFlow)
    ) {
      return entry;
    }
    const branchCashFlow = branchCashByDay.get(entry.day);
    if (branchCashFlow === undefined) return entry;
    changed = true;
    return {
      ...entry,
      operatingCashFlow: Math.round((entry.operatingCashFlow + branchCashFlow) * 100) / 100,
      netCashFlow: Math.round((entry.netCashFlow + branchCashFlow) * 100) / 100,
    };
  });
  return changed ? { ...state, history: nextHistory } : state;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function fixWarehouseStock(value: unknown): Array<{ id: string; quantity: number }> {
  const source: unknown[] = Array.isArray(value) ? value : [];
  return INGREDIENTS.map((definition) => {
    const found = source.find(
      (item) =>
        isRecord(item) &&
        item.id === definition.id &&
        isFiniteNumber(item.quantity) &&
        item.quantity >= 0,
    );
    return {
      id: definition.id,
      quantity: isRecord(found) && isFiniteNumber(found.quantity) ? found.quantity : 0,
    };
  });
}

function fixLegacyReports(
  value: unknown,
  isMain: boolean,
  hqEstablished: boolean,
  dailyCost: number,
  discountRate: number,
): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((report) => {
    if (!isRecord(report)) return report;
    const ingredientCost = isFiniteNumber(report.ingredientCost) ? report.ingredientCost : 0;
    const expiredCost = isFiniteNumber(report.expiredCost) ? report.expiredCost : 0;
    const hqDiscountSaved =
      isFiniteNumber(report.hqDiscountSaved) && report.hqDiscountSaved >= 0
        ? report.hqDiscountSaved
        : hqEstablished && discountRate > 0 && discountRate < 1
          ? roundMoney(((ingredientCost + expiredCost) * discountRate) / (1 - discountRate))
          : 0;
    const logisticsCost =
      isFiniteNumber(report.logisticsCost) && report.logisticsCost >= 0
        ? report.logisticsCost
        : hqEstablished && isMain
          ? dailyCost
          : 0;
    const eventCost = isFiniteNumber(report.eventCost) && report.eventCost >= 0 ? report.eventCost : 0;
    return {
      ...report,
      hqDiscountSaved,
      logisticsCost,
      eventCost,
      supplyChainEvent: report.supplyChainEvent === undefined ? null : report.supplyChainEvent,
    };
  });
}

function addChainStateFields(
  value: unknown,
  isMain: boolean,
  shared?: { hqEstablished: boolean; dailyCost: number; discountRate: number },
): unknown {
  if (!isRecord(value)) return value;
  const hqRecord = isRecord(value.headquarters) ? value.headquarters : null;
  const hqEstablished = hqRecord?.established === true;
  const logisticsLevel =
    hqEstablished && hqRecord && isFiniteNumber(hqRecord.logisticsLevel)
      ? LOGISTICS_LEVELS.find((item) => item.level === hqRecord.logisticsLevel)
      : undefined;
  const context =
    shared ?? {
      hqEstablished,
      dailyCost: logisticsLevel?.dailyCost ?? 0,
      discountRate: logisticsLevel?.purchaseDiscount ?? 0,
    };
  const extraSource: unknown[] = Array.isArray(value.extraBranches) ? value.extraBranches : [];
  const extraBranches = extraSource.map((branch) => addChainStateFields(branch, false, context));
  const secondBranch =
    value.secondBranch === undefined
      ? null
      : isRecord(value.secondBranch)
        ? addChainStateFields(value.secondBranch, false, context)
        : value.secondBranch;
  const supplierContractId =
    typeof value.supplierContractId === "string" && supplierIds.has(value.supplierContractId)
      ? value.supplierContractId
      : null;
  return {
    ...value,
    history: fixLegacyReports(
      value.history,
      isMain,
      context.hqEstablished,
      context.dailyCost,
      context.discountRate,
    ),
    secondBranch,
    extraBranches,
    supplierContractId,
    hqWarehouse: fixWarehouseStock(value.hqWarehouse),
    hqAutoManage: typeof value.hqAutoManage === "boolean" ? value.hqAutoManage : false,
    lastSupplyChainEvent:
      value.lastSupplyChainEvent === undefined || value.lastSupplyChainEvent === null
        ? null
        : value.lastSupplyChainEvent,
  };
}

function hasMeaningfulCompanyTotals(value: unknown): boolean {
  return (
    isCompanyTotals(value) &&
    [
      value.totalRevenue,
      value.totalNetProfit,
      value.totalIngredientCost,
      value.totalExpiredCost,
      value.hqDiscountSaved,
      value.logisticsCost,
      value.eventCost,
    ].some((entry) => entry !== 0)
  );
}

function addCompanyTotalsFromHistory(state: unknown): unknown {
  if (!isRecord(state)) return state;
  if (hasMeaningfulCompanyTotals(state.companyTotals)) return state;
  const stores: Record<string, unknown>[] = [state];
  if (isRecord(state.secondBranch)) stores.push(state.secondBranch);
  if (Array.isArray(state.extraBranches)) {
    for (const branch of state.extraBranches) {
      if (isRecord(branch)) stores.push(branch);
    }
  }
  let totalIngredientCost = 0;
  let totalExpiredCost = 0;
  let hqDiscountSaved = 0;
  let logisticsCost = 0;
  let eventCost = 0;
  for (const store of stores) {
    const history: unknown[] = Array.isArray(store.history) ? store.history : [];
    for (const report of history) {
      if (!isRecord(report)) continue;
      const ingredientCost = isFiniteNumber(report.ingredientCost) ? report.ingredientCost : 0;
      const expiredCost = isFiniteNumber(report.expiredCost) ? report.expiredCost : 0;
      totalIngredientCost += ingredientCost + expiredCost;
      totalExpiredCost += expiredCost;
      hqDiscountSaved += isFiniteNumber(report.hqDiscountSaved) ? report.hqDiscountSaved : 0;
      logisticsCost += isFiniteNumber(report.logisticsCost) ? report.logisticsCost : 0;
      eventCost += isFiniteNumber(report.eventCost) ? report.eventCost : 0;
    }
  }
  const sumStoreTotal = (field: "totalRevenue" | "totalNetProfit", historyField: "revenue" | "netProfit"): number =>
    stores.reduce<number>((sum, store) => {
      if (isFiniteNumber(store[field])) return sum + store[field];
      const history: unknown[] = Array.isArray(store.history) ? store.history : [];
      return (
        sum +
        history.reduce<number>(
          (historySum, report) =>
            historySum +
            (isRecord(report) && isFiniteNumber(report[historyField]) ? report[historyField] : 0),
          0,
        )
      );
    }, 0);
  return {
    ...state,
    companyTotals: {
      totalRevenue: roundMoney(sumStoreTotal("totalRevenue", "revenue")),
      totalNetProfit: roundMoney(sumStoreTotal("totalNetProfit", "netProfit")),
      totalIngredientCost: roundMoney(totalIngredientCost),
      totalExpiredCost: roundMoney(totalExpiredCost),
      hqDiscountSaved: roundMoney(hqDiscountSaved),
      logisticsCost: roundMoney(logisticsCost),
      eventCost: roundMoney(eventCost),
    },
  };
}

function addChainLogisticsFields(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const next: Record<string, unknown> = {
    ...value,
    chainLogisticsAuto: typeof value.chainLogisticsAuto === "boolean" ? value.chainLogisticsAuto : false,
    warehouseSupplierOrders: Array.isArray(value.warehouseSupplierOrders) ? value.warehouseSupplierOrders : [],
    history: Array.isArray(value.history)
      ? value.history.map((report) =>
          isRecord(report)
            ? { ...report, chainLogistics: report.chainLogistics === undefined ? null : report.chainLogistics }
            : report,
        )
      : value.history,
  };
  if (isRecord(value.secondBranch)) next.secondBranch = addChainLogisticsFields(value.secondBranch);
  if (Array.isArray(value.extraBranches)) {
    next.extraBranches = value.extraBranches.map((branch) => addChainLogisticsFields(branch));
  }
  return next;
}

function normalizeChainStoreRules(value: unknown, count: number): unknown[] {
  const rawRules = Array.isArray(value) ? value : [];
  const fallback = {
    orderThreshold: CHAIN_LOGISTICS_POLICY.defaultOrderThreshold,
    transferPriority: "normal" as const,
  };
  return Array.from({ length: Math.max(1, count) }, (_, index) => {
    const rule = rawRules[index];
    if (!isRecord(rule)) return { ...fallback };
    const threshold =
      typeof rule.orderThreshold === "number" && Number.isFinite(rule.orderThreshold)
        ? Math.min(
            CHAIN_LOGISTICS_POLICY.maxOrderThreshold,
            Math.max(CHAIN_LOGISTICS_POLICY.minOrderThreshold, Math.round(rule.orderThreshold)),
          )
        : fallback.orderThreshold;
    const priority =
      rule.transferPriority === "high" || rule.transferPriority === "normal" || rule.transferPriority === "low"
        ? rule.transferPriority
        : fallback.transferPriority;
    return { orderThreshold: threshold, transferPriority: priority };
  });
}

function getIngredientCapacityForReorder(ingredientId: string): number {
  const definition = INGREDIENTS.find((item) => item.id === ingredientId);
  return definition ? definition.capacity : 0;
}

function oldDefaultReorderPoint(ingredientId: string): number {
  const capacity = getIngredientCapacityForReorder(ingredientId);
  return Math.min(capacity, Math.max(10, Math.round((capacity * 0.15) / 5) * 5));
}

function newDefaultReorderPoint(ingredientId: string): number {
  const capacity = getIngredientCapacityForReorder(ingredientId);
  return Math.min(capacity, Math.max(20, Math.round((capacity * 0.75) / 5) * 5));
}

function normalizeAutoOrderReorderRules(value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (!Array.isArray(value.autoOrderRules)) return value;
  const nextRules = value.autoOrderRules.map((rule) => {
    if (!isRecord(rule)) return rule;
    const ingredientId = typeof rule.ingredientId === "string" ? rule.ingredientId : "";
    const reorderPoint = typeof rule.reorderPoint === "number" ? rule.reorderPoint : null;
    if (reorderPoint === null || reorderPoint !== oldDefaultReorderPoint(ingredientId)) {
      return rule;
    }
    return { ...rule, reorderPoint: newDefaultReorderPoint(ingredientId) };
  });
  const next: Record<string, unknown> = { ...value, autoOrderRules: nextRules };
  if (isRecord(value.secondBranch)) {
    next.secondBranch = normalizeAutoOrderReorderRules(value.secondBranch);
  }
  if (Array.isArray(value.extraBranches)) {
    next.extraBranches = value.extraBranches.map((branch) => normalizeAutoOrderReorderRules(branch));
  }
  return next;
}

function addChainStoreRuleFields(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const extraBranches = Array.isArray(value.extraBranches) ? value.extraBranches : [];
  const storeCount = 1 + (isRecord(value.secondBranch) ? 1 : 0) + extraBranches.length;
  const budget =
    typeof value.chainTransferBudget === "number" &&
    Number.isFinite(value.chainTransferBudget) &&
    value.chainTransferBudget >= 0
      ? Math.min(CHAIN_LOGISTICS_POLICY.maxTransferBudget, Math.round(value.chainTransferBudget * 100) / 100)
      : CHAIN_LOGISTICS_POLICY.defaultTransferBudget;
  const next: Record<string, unknown> = {
    ...value,
    chainStoreRules: normalizeChainStoreRules(value.chainStoreRules, storeCount),
    chainTransferBudget: budget,
  };
  if (isRecord(value.secondBranch)) next.secondBranch = addChainStoreRuleFields(value.secondBranch);
  if (Array.isArray(value.extraBranches)) {
    next.extraBranches = value.extraBranches.map((branch) => addChainStoreRuleFields(branch));
  }
  return next;
}

const SAVE_MIGRATIONS: Readonly<Record<number, SaveMigration>> = {
  1: (data) => ({ ...data, version: 2, state: addCashRiskFields(data.state) }),
  2: (data) => ({ ...data, version: 3, state: addYesterdaySettings(data.state) }),
  3: (data) => ({ ...data, version: 4, state: addBranchTaxToFinance(data.state) }),
  4: (data) => ({ ...data, version: 5, state: addBranchCashFlowToHistory(data.state) }),
  5: (data) => ({
    ...data,
    version: 6,
    state: addCompanyTotalsFromHistory(addChainStateFields(data.state, true)),
  }),
  6: (data) => ({ ...data, version: 7, state: addChainLogisticsFields(data.state) }),
  7: (data) => ({ ...data, version: 8, state: addChainStoreRuleFields(data.state) }),
  8: (data) => ({ ...data, version: 9, state: normalizeAutoOrderReorderRules(data.state) }),
};

const businessTypeIds = new Set<string>(BUSINESS_TYPES.map((item) => item.id));
const districtIds = new Set<string>(DISTRICTS.map((item) => item.id));
const ingredientIds = new Set<string>(INGREDIENTS.map((item) => item.id));
const supplierIds = new Set<string>(SUPPLIERS.map((item) => item.id));
const regionIds = new Set<string>(MARKET_REGIONS.map((item) => item.id));
const staffRoles = new Set<string>(["service", "kitchen"]);
const macroPhases = new Set<string>(["expansion", "stable", "slowdown", "recession"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isRecipeRequirement(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.ingredientId === "string" &&
    ingredientIds.has(value.ingredientId) &&
    isFiniteNumber(value.quantity) &&
    value.quantity > 0
  );
}

function isMenuItem(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.name) &&
    isString(value.description) &&
    isFiniteNumber(value.price) &&
    isFiniteNumber(value.popularity) &&
    isFiniteNumber(value.cookMinutes) &&
    Array.isArray(value.recipe) &&
    value.recipe.every(isRecipeRequirement)
  );
}

function isEmployee(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.name) &&
    typeof value.role === "string" &&
    staffRoles.has(value.role) &&
    isFiniteNumber(value.skill) &&
    isFiniteNumber(value.dailyWage) &&
    isFiniteNumber(value.satisfaction)
  );
}

function isIngredientStock(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    ingredientIds.has(value.id) &&
    isFiniteNumber(value.quantity) &&
    value.quantity >= 0
  );
}

function isIngredientBatch(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    typeof value.ingredientId === "string" &&
    ingredientIds.has(value.ingredientId) &&
    isFiniteNumber(value.quantity) &&
    value.quantity > 0 &&
    isFiniteNumber(value.purchasedOn) &&
    isFiniteNumber(value.expiresOn)
  );
}

function isSupplierState(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.supplierId === "string" &&
    supplierIds.has(value.supplierId) &&
    isFiniteNumber(value.unitPrice) &&
    isFiniteNumber(value.priceMultiplier) &&
    isFiniteNumber(value.reliability)
  );
}

function isSupplierOrder(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    typeof value.supplierId === "string" &&
    supplierIds.has(value.supplierId) &&
    typeof value.ingredientId === "string" &&
    ingredientIds.has(value.ingredientId) &&
    isFiniteNumber(value.quantity) &&
    value.quantity > 0 &&
    isFiniteNumber(value.unitPrice) &&
    value.unitPrice >= 0 &&
    isFiniteNumber(value.totalCost) &&
    value.totalCost >= 0 &&
    isFiniteNumber(value.orderedOn) &&
    isFiniteNumber(value.baseArrivesOn) &&
    isFiniteNumber(value.delayDays) &&
    isFiniteNumber(value.arrivesOn) &&
    (value.status === "pending" || value.status === "delivered")
  );
}

function isAutoOrderRule(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.ingredientId === "string" &&
    ingredientIds.has(value.ingredientId) &&
    typeof value.enabled === "boolean" &&
    isFiniteNumber(value.reorderPoint) &&
    isFiniteNumber(value.orderQuantity)
  );
}

function isChainStoreRule(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.orderThreshold) &&
    value.orderThreshold >= CHAIN_LOGISTICS_POLICY.minOrderThreshold &&
    value.orderThreshold <= CHAIN_LOGISTICS_POLICY.maxOrderThreshold &&
    (value.transferPriority === "high" || value.transferPriority === "normal" || value.transferPriority === "low")
  );
}

function isManager(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.name) &&
    isFiniteNumber(value.dailyWage) &&
    isFiniteNumber(value.hiredOn)
  );
}

function isStoreSettingsSnapshot(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.day) &&
    typeof value.discountExpiring === "boolean" &&
    typeof value.emergencyMenuAdjust === "boolean" &&
    isRecord(value.menuPrices) &&
    Object.values(value.menuPrices).every(isFiniteNumber) &&
    Array.isArray(value.autoOrderRules) &&
    value.autoOrderRules.every(isAutoOrderRule)
  );
}

function isHeadquarters(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.established === "boolean" &&
    isFiniteNumber(value.logisticsLevel) &&
    Number.isInteger(value.logisticsLevel) &&
    LOGISTICS_LEVELS.some((item) => item.level === value.logisticsLevel)
  );
}

function isSupplyChainEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isFiniteNumber(value.day) &&
    Number.isInteger(value.day) &&
    value.day >= 1 &&
    isString(value.title) &&
    isString(value.detail) &&
    typeof value.mitigated === "boolean" &&
    isFiniteNumber(value.cost) &&
    value.cost >= 0
  );
}

function isCompanyTotals(value: unknown): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    isFiniteNumber(value.totalRevenue) &&
    isFiniteNumber(value.totalNetProfit) &&
    isFiniteNumber(value.totalIngredientCost) &&
    value.totalIngredientCost >= 0 &&
    isFiniteNumber(value.totalExpiredCost) &&
    value.totalExpiredCost >= 0 &&
    isFiniteNumber(value.hqDiscountSaved) &&
    value.hqDiscountSaved >= 0 &&
    isFiniteNumber(value.logisticsCost) &&
    value.logisticsCost >= 0 &&
    isFiniteNumber(value.eventCost) &&
    value.eventCost >= 0
  );
}

function isChainLogisticsOrder(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.supplierId === "string" &&
    supplierIds.has(value.supplierId) &&
    typeof value.ingredientId === "string" &&
    ingredientIds.has(value.ingredientId) &&
    isFiniteNumber(value.quantity) &&
    value.quantity > 0 &&
    isFiniteNumber(value.unitPrice) &&
    value.unitPrice >= 0 &&
    isFiniteNumber(value.cost) &&
    value.cost >= 0 &&
    isFiniteNumber(value.baseArrivesOn) &&
    isFiniteNumber(value.delayDays) &&
    isFiniteNumber(value.arrivesOn)
  );
}

function isChainLogisticsRecord(value: unknown): boolean {
  return (
    isRecord(value) &&
    Array.isArray(value.transfers) &&
    value.transfers.every(
      (transfer) =>
        isRecord(transfer) &&
        isFiniteNumber(transfer.storeIndex) &&
        Number.isInteger(transfer.storeIndex) &&
        transfer.storeIndex >= 0 &&
        isString(transfer.storeName) &&
        typeof transfer.ingredientId === "string" &&
        ingredientIds.has(transfer.ingredientId) &&
        isFiniteNumber(transfer.quantity) &&
        transfer.quantity > 0,
    ) &&
    Array.isArray(value.orders) &&
    value.orders.every(isChainLogisticsOrder) &&
    Array.isArray(value.received) &&
    value.received.every(
      (receipt) =>
        isRecord(receipt) &&
        typeof receipt.ingredientId === "string" &&
        ingredientIds.has(receipt.ingredientId) &&
        isFiniteNumber(receipt.quantity) &&
        receipt.quantity > 0,
    ) &&
    isFiniteNumber(value.totalTransferred) &&
    value.totalTransferred >= 0 &&
    isFiniteNumber(value.totalOrderCost) &&
    value.totalOrderCost >= 0
  );
}

function isWarehouseStock(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== INGREDIENTS.length) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (!isIngredientStock(item) || seen.has(item.id)) return false;
    seen.add(item.id);
  }
  return seen.size === INGREDIENTS.length;
}

function isFranchise(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.established === "boolean" &&
    isFiniteNumber(value.royaltyRate) &&
    isFiniteNumber(value.totalRoyalties) &&
    isFiniteNumber(value.totalFees) &&
    isFiniteNumber(value.totalRecruitingCosts) &&
    Array.isArray(value.franchisees) &&
    value.franchisees.every(
      (item) =>
        isRecord(item) &&
        isString(item.id) &&
        isString(item.name) &&
        typeof item.districtId === "string" &&
        districtIds.has(item.districtId) &&
        isFiniteNumber(item.joinedOn) &&
        isFiniteNumber(item.satisfaction) &&
        isFiniteNumber(item.totalRoyalties) &&
        isFiniteNumber(item.lastRoyalty),
    )
  );
}

function isFinance(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.loan === null ||
      (isRecord(value.loan) &&
        isFiniteNumber(value.loan.principal) &&
        isFiniteNumber(value.loan.dailyInterestRate) &&
        isFiniteNumber(value.loan.borrowedOn))) &&
    typeof value.autoRepay === "boolean" &&
    isFiniteNumber(value.totalBorrowed) &&
    isFiniteNumber(value.totalRepaid) &&
    isFiniteNumber(value.totalInterestPaid) &&
    isFiniteNumber(value.totalTaxPaid)
  );
}

function isAcquisition(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.totalInvested) &&
    isFiniteNumber(value.totalSubsidiaryProfit) &&
    Array.isArray(value.subsidiaries) &&
    value.subsidiaries.every(
      (item) =>
        isRecord(item) &&
        isString(item.id) &&
        isString(item.name) &&
        typeof item.businessType === "string" &&
        businessTypeIds.has(item.businessType) &&
        isFiniteNumber(item.acquiredOn) &&
        isFiniteNumber(item.purchasePrice) &&
        isFiniteNumber(item.lastProfit) &&
        isFiniteNumber(item.totalProfit),
    )
  );
}

function isMacro(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.gdpGrowth) &&
    isFiniteNumber(value.inflationRate) &&
    isFiniteNumber(value.interestRate) &&
    isFiniteNumber(value.consumerConfidence) &&
    isFiniteNumber(value.unemploymentRate) &&
    typeof value.phase === "string" &&
    macroPhases.has(value.phase)
  );
}

function isMarketExpansion(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.totalInvested) &&
    isFiniteNumber(value.totalRegionalProfit) &&
    Array.isArray(value.regions) &&
    value.regions.every(
      (item) =>
        isRecord(item) &&
        typeof item.regionId === "string" &&
        regionIds.has(item.regionId) &&
        typeof item.entered === "boolean" &&
        (item.enteredOn === null || isFiniteNumber(item.enteredOn)) &&
        isFiniteNumber(item.lastRevenue) &&
        isFiniteNumber(item.lastProfit) &&
        isFiniteNumber(item.totalRevenue) &&
        isFiniteNumber(item.totalProfit),
    )
  );
}

const dailyReportNumberFields = [
  "day",
  "customersWanted",
  "customersServed",
  "revenue",
  "ingredientCost",
  "wages",
  "rent",
  "utilities",
  "tax",
  "interestExpense",
  "operatingCashFlow",
  "loanRepayment",
  "netCashFlow",
  "netProfit",
  "cashAfter",
  "reputationAfter",
  "brandReviewCount",
  "brandAverageRating",
  "hygieneAfter",
  "serviceScore",
  "waitMinutes",
  "reviewRating",
  "expiredCost",
  "discountAmount",
  "adjustedSales",
  "kitchenMinutesUsed",
  "kitchenMinutesCapacity",
  "royaltyIncome",
  "subsidiaryIncome",
  "regionalIncome",
] as const;

const dailyReportArrayFields = [
  "managerActions",
  "reviews",
  "ingredientStocksAfter",
  "expiredIngredients",
  "deliveredOrders",
  "autoOrders",
  "menuSales",
  "branchResults",
  "franchiseResults",
  "subsidiaryResults",
  "regionalResults",
] as const;

function isDailyReport(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !isString(value.storeGrade) ||
    typeof value.kitchenLimited !== "boolean" ||
    !dailyReportNumberFields.every((field) => isFiniteNumber(value[field])) ||
    !dailyReportArrayFields.every((field) => Array.isArray(value[field])) ||
    !isFiniteNumber(value.hqDiscountSaved) ||
    value.hqDiscountSaved < 0 ||
    !isFiniteNumber(value.logisticsCost) ||
    value.logisticsCost < 0 ||
    !isFiniteNumber(value.eventCost) ||
    value.eventCost < 0 ||
    (value.supplyChainEvent !== null && !isSupplyChainEvent(value.supplyChainEvent)) ||
    (value.chainLogistics !== null && !isChainLogisticsRecord(value.chainLogistics))
  ) {
    return false;
  }
  return (
    (value.managerActions as unknown[]).every(isString) &&
    (value.reviews as unknown[]).every(
      (review) =>
        isRecord(review) &&
        isString(review.author) &&
        isFiniteNumber(review.rating) &&
        isString(review.comment),
    ) &&
    (value.ingredientStocksAfter as unknown[]).every(isIngredientStock) &&
    (value.expiredIngredients as unknown[]).every(isIngredientStock) &&
    (value.deliveredOrders as unknown[]).every((delivery) => isRecord(delivery)) &&
    (value.autoOrders as unknown[]).every((order) => isRecord(order)) &&
    (value.menuSales as unknown[]).every(
      (sale) => isRecord(sale) && isString(sale.menuName) && isFiniteNumber(sale.sold),
    ) &&
    (value.branchResults as unknown[]).every(
      (branch) =>
        isRecord(branch) &&
        isString(branch.branchName) &&
        isString(branch.districtName) &&
        isFiniteNumber(branch.netProfit) &&
        isFiniteNumber(branch.revenue) &&
        isFiniteNumber(branch.customersServed),
    ) &&
    (value.franchiseResults as unknown[]).every(
      (result) => isRecord(result) && typeof result.left === "boolean",
    ) &&
    (value.subsidiaryResults as unknown[]).every(
      (result) => isRecord(result) && isString(result.name) && isFiniteNumber(result.profit),
    ) &&
    (value.regionalResults as unknown[]).every(
      (result) =>
        isRecord(result) &&
        isString(result.name) &&
        isString(result.country) &&
        isFiniteNumber(result.profit),
    )
  );
}

function isBusinessState(value: unknown, depth = 0): value is BusinessState {
  if (!isRecord(value) || depth > 1) return false;
  const secondBranch = value.secondBranch;
  const extraBranches = value.extraBranches;
  return (
    isString(value.businessName) &&
    typeof value.businessType === "string" &&
    businessTypeIds.has(value.businessType) &&
    isFiniteNumber(value.day) &&
    Number.isInteger(value.day) &&
    value.day >= 1 &&
    isFiniteNumber(value.cash) &&
    isFiniteNumber(value.cashShortageDays) &&
    Number.isInteger(value.cashShortageDays) &&
    value.cashShortageDays >= 0 &&
    (value.closedOn === null ||
      (isFiniteNumber(value.closedOn) &&
        Number.isInteger(value.closedOn) &&
        value.closedOn >= 1)) &&
    isFiniteNumber(value.totalRevenue) &&
    isFiniteNumber(value.totalNetProfit) &&
    isFiniteNumber(value.reputation) &&
    isFiniteNumber(value.brandReviewCount) &&
    isFiniteNumber(value.brandRatingTotal) &&
    isFiniteNumber(value.hygiene) &&
    typeof value.districtId === "string" &&
    districtIds.has(value.districtId) &&
    isFiniteNumber(value.staff) &&
    Array.isArray(value.employees) &&
    value.employees.every(isEmployee) &&
    isHeadquarters(value.headquarters) &&
    isFranchise(value.franchise) &&
    isFinance(value.finance) &&
    isAcquisition(value.acquisition) &&
    isMacro(value.macro) &&
    isMarketExpansion(value.marketExpansion) &&
    (value.manager === null || isManager(value.manager)) &&
    typeof value.autoManage === "boolean" &&
    isFiniteNumber(value.competitorPrice) &&
    isFiniteNumber(value.economyIndex) &&
    Array.isArray(value.ingredients) &&
    value.ingredients.every(isIngredientStock) &&
    Array.isArray(value.ingredientBatches) &&
    value.ingredientBatches.every(isIngredientBatch) &&
    Array.isArray(value.supplierOrders) &&
    value.supplierOrders.every(isSupplierOrder) &&
    Array.isArray(value.autoOrderRules) &&
    value.autoOrderRules.every(isAutoOrderRule) &&
    Array.isArray(value.suppliers) &&
    value.suppliers.every(isSupplierState) &&
    isFiniteNumber(value.kitchenLevel) &&
    isFiniteNumber(value.seatLevel) &&
    isFiniteNumber(value.interiorLevel) &&
    typeof value.discountExpiring === "boolean" &&
    typeof value.emergencyMenuAdjust === "boolean" &&
    Array.isArray(value.menus) &&
    value.menus.every(isMenuItem) &&
    Array.isArray(value.history) &&
    value.history.every(isDailyReport) &&
    (value.yesterdaySettings === null || isStoreSettingsSnapshot(value.yesterdaySettings)) &&
    (secondBranch === null || isBusinessState(secondBranch, depth + 1)) &&
    Array.isArray(extraBranches) &&
    extraBranches.length <= 2 &&
    (extraBranches.length === 0 || secondBranch !== null) &&
    extraBranches.every((branch) => isBusinessState(branch, depth + 1)) &&
    (value.supplierContractId === null ||
      (isString(value.supplierContractId) && supplierIds.has(value.supplierContractId))) &&
    (value.supplierContractId === null ||
      (isRecord(value.headquarters) && value.headquarters.established === true)) &&
    isWarehouseStock(value.hqWarehouse) &&
    typeof value.hqAutoManage === "boolean" &&
    typeof value.chainLogisticsAuto === "boolean" &&
    Array.isArray(value.warehouseSupplierOrders) &&
    value.warehouseSupplierOrders.every(isSupplierOrder) &&
    Array.isArray(value.chainStoreRules) &&
    value.chainStoreRules.length >= 1 &&
    value.chainStoreRules.length <= 4 &&
    value.chainStoreRules.every(isChainStoreRule) &&
    isFiniteNumber(value.chainTransferBudget) &&
    value.chainTransferBudget >= 0 &&
    value.chainTransferBudget <= CHAIN_LOGISTICS_POLICY.maxTransferBudget &&
    (value.lastSupplyChainEvent === null || isSupplyChainEvent(value.lastSupplyChainEvent)) &&
    (depth === 0
      ? isCompanyTotals(value.companyTotals)
      : value.companyTotals === undefined || isCompanyTotals(value.companyTotals))
  );
}

export function createSaveEnvelope(
  state: BusinessState,
  savedAt: string = new Date().toISOString(),
): SaveEnvelope {
  return { version: SAVE_VERSION, savedAt, state };
}

export function serializeSave(
  state: BusinessState,
  savedAt: string = new Date().toISOString(),
): string {
  return JSON.stringify(createSaveEnvelope(state, savedAt));
}

export function migrateSaveData(
  raw: Record<string, unknown>,
  targetVersion: number = SAVE_VERSION,
  migrations: Readonly<Record<number, SaveMigration>> = SAVE_MIGRATIONS,
): Record<string, unknown> | null {
  const version = raw.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return null;
  if (!Number.isInteger(targetVersion) || version > targetVersion) return null;
  let data = raw;
  let currentVersion = version;
  while (currentVersion < targetVersion) {
    const migration = migrations[currentVersion];
    if (!migration) return null;
    const next = migration(data);
    if (!isRecord(next)) return null;
    const nextVersion = next.version;
    if (
      typeof nextVersion !== "number" ||
      !Number.isInteger(nextVersion) ||
      nextVersion <= currentVersion ||
      nextVersion > targetVersion
    ) {
      return null;
    }
    data = next;
    currentVersion = nextVersion;
  }
  return data;
}

export function parseSave(raw: string | null): SaveLoadResult {
  if (raw === null || raw.trim() === "") {
    return { ok: false, reason: "empty", message: "저장된 게임이 없어요." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid", message: "저장 데이터가 손상됐어요." };
  }
  if (!isRecord(parsed)) {
    return { ok: false, reason: "invalid", message: "저장 데이터 형식이 올바르지 않아요." };
  }
  const version = parsed.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return { ok: false, reason: "invalid", message: "저장 데이터 버전이 올바르지 않아요." };
  }
  if (version > SAVE_VERSION) {
    return {
      ok: false,
      reason: "newer-version",
      message: "더 새로운 버전에서 만든 저장 데이터라 불러올 수 없어요.",
    };
  }
  const migrated = migrateSaveData(parsed);
  if (!migrated) {
    return { ok: false, reason: "invalid", message: "저장 데이터를 현재 버전으로 바꿀 수 없어요." };
  }
  if (!isString(migrated.savedAt) || !isBusinessState(migrated.state)) {
    return { ok: false, reason: "invalid", message: "저장 데이터 내용이 올바르지 않아요." };
  }
  return { ok: true, state: migrated.state, savedAt: migrated.savedAt };
}

export function getSlotStorageKey(slot: SaveSlotId): string {
  return `${SAVE_SLOT_PREFIX}${slot}`;
}

function getRawEnvelopeVersion(raw: string): number | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    return typeof parsed.version === "number" && Number.isInteger(parsed.version) ? parsed.version : null;
  } catch {
    return null;
  }
}

let backupIdCounter = 0;

function getRawEnvelopeSavedAt(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isString(parsed.savedAt)) return "";
    return Number.isNaN(new Date(parsed.savedAt).getTime()) ? "" : parsed.savedAt;
  } catch {
    return "";
  }
}

function normalizeBackupEntries(value: unknown): SaveBackupEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: SaveBackupEntry[] = [];
  for (let index = 0; index < value.length && entries.length < SAVE_BACKUP_LIMIT; index += 1) {
    const item = value[index];
    if (!isRecord(item) || !isString(item.raw) || item.raw.trim() === "") continue;
    const reason =
      isString(item.reason) && item.reason.trim() !== "" ? item.reason : SAVE_BACKUP_DEFAULT_REASON;
    const savedAt = isString(item.savedAt) ? item.savedAt : getRawEnvelopeSavedAt(item.raw);
    const backedUpAt = isString(item.backedUpAt) ? item.backedUpAt : savedAt;
    const id = isString(item.id) && item.id !== "" ? item.id : `backup-${index + 1}`;
    entries.push({ id, backedUpAt, savedAt, reason, raw: item.raw });
  }
  return entries;
}

function readStoredBackups(storage: SaveStorage): SaveBackupEntry[] {
  const historyRaw = storage.getItem(SAVE_BACKUP_HISTORY_KEY);
  if (historyRaw !== null && historyRaw.trim() !== "") {
    try {
      const entries = normalizeBackupEntries(JSON.parse(historyRaw));
      if (entries.length > 0) return entries;
    } catch {
      // Corrupt history falls back to the legacy single backup key.
    }
  }
  const legacyRaw = storage.getItem(SAVE_BACKUP_KEY);
  if (legacyRaw === null || legacyRaw.trim() === "") return [];
  const savedAt = getRawEnvelopeSavedAt(legacyRaw);
  return [{ id: "legacy", backedUpAt: savedAt, savedAt, reason: SAVE_BACKUP_DEFAULT_REASON, raw: legacyRaw }];
}

export function listBackupSaves(storage: SaveStorage): SaveBackupEntry[] {
  try {
    return readStoredBackups(storage);
  } catch {
    return [];
  }
}

export function backupRawSave(storage: SaveStorage, raw: string, options: SaveBackupOptions = {}): boolean {
  const reason = options.reason?.trim() || SAVE_BACKUP_DEFAULT_REASON;
  const backedUpAt = options.backedUpAt ?? new Date().toISOString();
  let existing: SaveBackupEntry[] = [];
  try {
    existing = readStoredBackups(storage);
  } catch {
    existing = [];
  }
  backupIdCounter += 1;
  const entry: SaveBackupEntry = {
    id: `backup-${Date.now().toString(36)}-${backupIdCounter}`,
    backedUpAt,
    savedAt: getRawEnvelopeSavedAt(raw),
    reason,
    raw,
  };
  const entries = [entry, ...existing.filter((item) => item.raw !== raw)].slice(0, SAVE_BACKUP_LIMIT);
  try {
    storage.setItem(SAVE_BACKUP_HISTORY_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function backupLegacyRaw(
  storage: SaveStorage,
  raw: string,
  reason: string = SAVE_BACKUP_DEFAULT_REASON,
  backedUpAt?: string,
): boolean {
  const version = getRawEnvelopeVersion(raw);
  if (version === null || version >= SAVE_VERSION) return false;
  return backupRawSave(storage, raw, { reason, backedUpAt });
}

function loadSaveFromKey(storage: SaveStorage, key: string, backupLegacy: boolean): SaveLoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { ok: false, reason: "unreadable", message: "브라우저 저장소를 읽을 수 없어요." };
  }
  const parsed = parseSave(raw);
  if (parsed.ok && backupLegacy && raw !== null) backupLegacyRaw(storage, raw);
  return parsed;
}

export function loadSave(storage: SaveStorage): SaveLoadResult {
  return loadSaveFromKey(storage, SAVE_STORAGE_KEY, true);
}

export function saveToSlot(
  storage: SaveStorage,
  slot: SaveSlotId,
  state: BusinessState,
  savedAt: string = new Date().toISOString(),
): SaveWriteResult {
  if (!isBusinessState(state)) {
    return { ok: false, message: "저장할 수 없는 게임 상태예요." };
  }
  try {
    storage.setItem(getSlotStorageKey(slot), serializeSave(state, savedAt));
    return { ok: true, savedAt };
  } catch {
    return { ok: false, message: "브라우저 저장소에 저장하지 못했어요." };
  }
}

export function loadSlotSave(storage: SaveStorage, slot: SaveSlotId): SaveLoadResult {
  return loadSaveFromKey(storage, getSlotStorageKey(slot), true);
}

export function clearSlotSave(storage: SaveStorage, slot: SaveSlotId): boolean {
  try {
    storage.removeItem(getSlotStorageKey(slot));
    return true;
  } catch {
    return false;
  }
}

export function loadBackupSave(storage: SaveStorage, backupId?: string): SaveLoadResult {
  let entries: SaveBackupEntry[];
  try {
    entries = readStoredBackups(storage);
  } catch {
    return { ok: false, reason: "unreadable", message: "브라우저 저장소를 읽을 수 없어요." };
  }
  if (entries.length === 0) {
    return { ok: false, reason: "empty", message: "복원할 백업이 없어요." };
  }
  const entry = backupId ? entries.find((item) => item.id === backupId) : entries[0];
  if (!entry) {
    return { ok: false, reason: "empty", message: "복원할 백업을 찾을 수 없어요." };
  }
  return parseSave(entry.raw);
}

export function writeSave(
  storage: SaveStorage,
  state: BusinessState,
  savedAt: string = new Date().toISOString(),
): SaveWriteResult {
  if (!isBusinessState(state)) {
    return { ok: false, message: "저장할 수 없는 게임 상태예요." };
  }
  try {
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(state, savedAt));
    return { ok: true, savedAt };
  } catch {
    return { ok: false, message: "브라우저 저장소에 저장하지 못했어요." };
  }
}

export function clearSave(storage: SaveStorage): boolean {
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
