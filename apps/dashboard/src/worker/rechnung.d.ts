declare module '*/calc/open-items.mjs' {
  export function buildOpenItems(packets: unknown[], projects: Map<string, { customer: string; invoiceTo: string }>, rules: unknown, now: string): { items: unknown[]; pending: unknown[] };
}
declare module '*/calc/dunning.mjs' {
  export function dunningRules(input?: Record<string, unknown>): Record<string, number>;
  export const stageLabels: Record<string, string>;
}
