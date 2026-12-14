declare module '*/calc/open-items.mjs' {
  export function buildOpenItems(packets: unknown[], projects: Map<string, { customer: string; invoiceTo: string }>, rules: unknown, now: string): { items: unknown[]; pending: unknown[] };
}
declare module '*/mail/secret.mjs' {
  export function seal(env: unknown, value: string): Promise<string>;
  export function open(env: unknown, sealed: string): Promise<string>;
}
declare module '*/calc/dunning.mjs' {
  export function dunningRules(input?: Record<string, unknown>): Record<string, number>;
  export const stageLabels: Record<string, string>;
}
declare module '*/calc/invoice-account.mjs' {
  export function invoiceAccount(invoice: unknown, net: number): { status: string };
}
declare module '*/calc/model.mjs' {
  export function invoiceLines(packet: unknown): unknown[];
  export function sum(lines: unknown[]): number;
}
