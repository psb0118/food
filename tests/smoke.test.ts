// @ts-expect-error Vitest runs in Node, but the browser tsconfig has no Node type definitions.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const mainSource = readFileSync("src/main.ts", "utf8");

describe("app smoke", () => {
  it("renders the main screens", () => {
    expect(mainSource).toContain('id="startupScreen"');
    expect(mainSource).toContain('id="opsScreen"');
    expect(mainSource).toContain('id="expandScreen"');
    expect(mainSource).toContain('id="closureScreen"');
  });

  it("wires the primary actions", () => {
    expect(mainSource).toContain("#startBusiness");
    expect(mainSource).toContain("#runDayAction");
    expect(mainSource).toContain("#openBusiness");
    expect(mainSource).toContain("#newGame");
  });

  it("labels main-store report figures and shows branch tax on branch days", () => {
    expect(mainSource).toContain('hasBranch ? "본점 순이익" : "순이익"');
    expect(mainSource).toContain('hasBranch ? "본점 영업이익" : "영업이익"');
    expect(mainSource).toContain('hasBranch ? "본점 손익" : "손익"');
    expect(mainSource).toContain('hasBranch ? "전체 현금 순변화" : "현금 순변화"');
    expect(mainSource).toContain('hasBranch ? "전체 현금 흐름" : "현금 흐름"');
    expect(mainSource).toContain("손익은 본점 기준이고, 현금 흐름은 전체 매장을 합산해요");
    expect(mainSource).toContain('label: "세금 합계"');
    expect(mainSource).toContain("전체 매장 최근 영업 기준");
    expect(mainSource).toContain('class="report-basis-note"');
    expect(mainSource).toContain("세금 ${money(branch.tax)}");
    expect(mainSource).toContain("본점 ${rawSales}");
    expect(mainSource).toContain('hasBranch ? "본점 운영" : "운영"');
    expect(mainSource).toContain('hasBranch ? "본점 리뷰" : "리뷰"');
    expect(mainSource).toContain('hasBranch ? "본점 누적 리뷰" : "누적 리뷰"');
    expect(mainSource).toContain("마지막 하루 본점 순이익");
    expect(mainSource).toContain('plRow("폐기 손실", money(latest.expiredCost))');
  });

  it("uses the selected store for brand stats and grade", () => {
    expect(mainSource).toContain("`${Math.round(view.reputation)} / 100`");
    expect(mainSource).toContain("`${view.brandReviewCount}개`");
    expect(mainSource).toContain("getBrandAverageRating(view)");
    expect(mainSource).toContain("renderGrades(view)");
  });

  it("shows logistics discounts and delivery speedup on purchasing screens", () => {
    expect(mainSource).toContain("getPurchaseDiscount(store)");
    expect(mainSource).toContain("const purchaseUnitCost = Math.round(definition.unitCost * (1 - purchaseDiscount) * 100) / 100;");
    expect(mainSource).toContain("const deliveryDays = Math.max(1, supplier.deliveryDays - deliverySpeedup);");
    expect(mainSource).toContain("공동 구매 -${Math.round(purchaseDiscount * 100)}%");
    expect(mainSource).toContain("getMenuCost(menu, store)");
    expect(mainSource).toContain("const discount = getPurchaseDiscount(store);");
  });
});