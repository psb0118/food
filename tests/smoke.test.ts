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
    expect(mainSource).toContain("손익은 본점 기준이고, 현금 흐름은 두 매장을 합산해요");
    expect(mainSource).toContain('label: "세금 합계"');
    expect(mainSource).toContain("전체 매장 최근 영업 기준");
    expect(mainSource).toContain('class="report-basis-note"');
    expect(mainSource).toContain("세금 ${money(branch.tax)}");
  });
});