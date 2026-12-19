export type OpsTabId = "menu" | "stock" | "staff" | "facility" | "manager";

export interface OpsTabDefinition {
  id: OpsTabId;
  label: string;
  panelId: string;
}

export const OPS_TABS: readonly OpsTabDefinition[] = [
  { id: "menu", label: "메뉴 관리", panelId: "opsPanelMenu" },
  { id: "stock", label: "재고 및 발주", panelId: "opsPanelStock" },
  { id: "staff", label: "직원 관리", panelId: "opsPanelStaff" },
  { id: "facility", label: "시설 및 위생", panelId: "opsPanelFacility" },
  { id: "manager", label: "매니저 및 자동 운영", panelId: "opsPanelManager" },
];

export const DEFAULT_OPS_TAB: OpsTabId = "menu";

export function isOpsTabId(value: string | undefined): value is OpsTabId {
  return OPS_TABS.some((tab) => tab.id === value);
}
