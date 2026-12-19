// @ts-expect-error Vitest runs in Node, but the browser tsconfig has no Node type definitions.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const mainSource = readFileSync("src/main.ts", "utf8");

const ORIGINAL_IDS = [
  "acquisitionBadge", "acquisitionLockNote", "acquisitionPanel", "acquisitionSection", "actionBar", "actionCash",
  "actionDay", "actionNotice", "actionStatus", "autoPresetButtons", "autoPresetHint", "branchBadge", "branchDistrict",
  "branchLockNote", "branchPanel", "branchSection", "brandAverageRating", "brandReputation", "brandReviewCount",
  "brandSection", "businessStatus", "businessTypeCaption", "cashValue", "cleanStore", "cleanStoreReason",
  "closureReason", "closureRecoveryList", "closureScreen", "closureSummary", "competitorLabel", "competitorValue",
  "confirmCancel", "confirmConfirm", "confirmDialog", "confirmMessage", "confirmTitle", "dayValue", "demandLabel",
  "demandValue", "developLabel", "developMenu", "discountExpiring", "districtCompetition", "districtDescription",
  "districtList", "districtName", "districtRent", "districtSpending", "districtTraffic", "economyValue",
  "emergencyMenuAdjust", "expandScreen", "facilityHint", "facilityList", "facilityValue", "financeBadge",
  "financePanel", "financeScreen", "financeSection", "firstGoalGuide", "franchiseBadge", "franchiseDistrict",
  "franchiseLockNote", "franchisePanel", "franchiseSection", "goalBadge", "goalPanelBody", "goalScreen",
  "goalSection", "gradeList", "gradeNextText", "gradeProgressBar", "hireKitchen", "hireService", "hqBadge",
  "hqLockNote", "hqPanel", "hqSection", "hygieneControlValue", "hygieneValue", "ingredientHeading", "ingredientList",
  "introDescription", "introTitle", "loanAmount", "managerPanel", "managerValue", "marketSection", "menuCount",
  "menuHeading", "menuList", "menuNotice", "newGame", "newMenuCost", "newMenuName", "newMenuPrice", "newMenuRecipe",
  "openBusiness", "opsScreen", "opsSection", "orderAssistant", "orderRecommended", "quickSettings",
  "recommendedOrderCost", "recommendedOrderText", "regionBadge", "regionLockNote", "regionPanel", "regionSection",
  "repayAmount", "repeatYesterday", "reportList", "reportScreen", "reportSection", "reputationValue",
  "restartAfterClosure", "riskBadge", "riskPanelBody", "riskSection", "runDayAction", "saveStatus", "sceneDay",
  "sceneSection", "sceneStatusBadge", "sceneStoreBadge", "sceneSummary", "sceneTitle", "serviceValue", "staffHint",
  "staffList", "staffSummary", "staffValue", "startBusiness", "startupDetail", "startupNotice", "startupScreen",
  "startupTypes", "storeGradeBadge", "storeScene", "storeScreen", "storeTabs", "supplierList", "supplierOrderList",
  "todayScreen", "todoBadge", "todoChecklist", "todoSection", "waitValue", "yesterdaySettingsHint",
];

const ORIGINAL_DATA_ATTRIBUTES = [
  "data-acquire-company", "data-auto-delta", "data-auto-point", "data-auto-preset", "data-auto-toggle",
  "data-buy-ingredient", "data-delta", "data-dismiss-manager", "data-dismiss-staff", "data-enter-region",
  "data-establish-franchise", "data-establish-hq", "data-hire-manager", "data-menu-price", "data-move-district",
  "data-open-branch", "data-order-ingredient", "data-recipe-ingredient", "data-recruit-franchisee",
  "data-remove-menu", "data-repay-loan", "data-report-day", "data-report-details", "data-royalty-delta",
  "data-screen", "data-screen-tab", "data-staff-wage", "data-startup-type", "data-store-tab", "data-take-loan",
  "data-terminate-franchisee", "data-todo-open", "data-toggle-auto-manage", "data-toggle-auto-repay",
  "data-toggle-panel", "data-train-staff", "data-upgrade-facility", "data-upgrade-logistics",
];

describe("DOM preservation", () => {
  it("keeps every original element id in the markup", () => {
    for (const id of ORIGINAL_IDS) {
      expect(mainSource).toContain(`id="${id}"`);
    }
  });

  it("keeps every original data attribute hook", () => {
    for (const attribute of ORIGINAL_DATA_ATTRIBUTES) {
      expect(mainSource).toContain(attribute);
    }
  });
});
