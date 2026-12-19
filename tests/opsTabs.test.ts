// @ts-expect-error Vitest runs in Node, but the browser tsconfig has no Node type definitions.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_OPS_TAB, OPS_TABS, isOpsTabId } from "../src/opsTabs";

const mainSource = readFileSync("src/main.ts", "utf8");
const cssSource = readFileSync("src/style.css", "utf8");

describe("operations management tabs", () => {
  it("defines the five management tabs with unique ids and panels", () => {
    expect(OPS_TABS.map((tab) => tab.label)).toEqual([
      "메뉴 관리",
      "재고 및 발주",
      "직원 관리",
      "시설 및 위생",
      "매니저 및 자동 운영",
    ]);
    expect(new Set(OPS_TABS.map((tab) => tab.id)).size).toBe(OPS_TABS.length);
    expect(new Set(OPS_TABS.map((tab) => tab.panelId)).size).toBe(OPS_TABS.length);
    expect(isOpsTabId(DEFAULT_OPS_TAB)).toBe(true);
    expect(OPS_TABS.some((tab) => tab.id === DEFAULT_OPS_TAB)).toBe(true);
    expect(isOpsTabId("stock")).toBe(true);
    expect(isOpsTabId("missing")).toBe(false);
  });

  it("renders accessible tabs and panels and wires tab switching", () => {
    expect(mainSource).toContain('id="opsTabs"');
    expect(mainSource).toContain('role="tablist"');
    expect(mainSource).toContain("data-ops-pane=");
    expect(mainSource).toContain('aria-controls="${tab.panelId}"');
    expect(mainSource).toContain('data-ops-tab="${tab.id}"');
    for (const tab of OPS_TABS) {
      expect(mainSource).toContain(`id="${tab.panelId}"`);
      expect(mainSource).toContain(`aria-labelledby="opsTab-${tab.id}"`);
      expect(mainSource).toContain(`data-ops-pane="${tab.id}"`);
    }
    expect(mainSource).toContain('addEventListener("click"');
    expect(mainSource).toContain("showOpsTab(");
    expect(mainSource).toContain("ArrowRight");
    expect(mainSource).toContain("ArrowLeft");
    expect(mainSource).toContain("revealOpsTabForTarget");
    expect(mainSource).toContain("pane.hidden = pane.dataset.opsPane !== nextTab");
  });

  it("keeps the tab bar separate from the scrolling management content", () => {
    expect(cssSource).toContain(".ops-tabbar");
    expect(cssSource).toContain(".ops-panels");
    expect(cssSource).toMatch(/\.ops-panels\s*\{[^}]*overflow:\s*visible/s);
    expect(cssSource).not.toMatch(/\.ops-panels\s*\{[^}]*overflow-y:\s*auto/s);
    expect(cssSource).toMatch(/\.ops-tabbar\s*\{[^}]*position:\s*sticky/s);
    expect(cssSource).toMatch(/\.screen-ops #opsSection\s*\{[^}]*max-height:\s*none/s);
    expect(cssSource).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(cssSource).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
  });
});
