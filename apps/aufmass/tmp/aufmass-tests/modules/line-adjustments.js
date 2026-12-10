import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/line-adjustments.ts
function remarkAdjustment(remark) {
  const match = /^\s*([+\-−–])\s*(?:(\d+(?:[.,]\d+)?)\s*%)?/.exec(remark);
  return match ? { sign: match[1] === "+" ? 1 : -1, suggested: match[2] === void 0 ? void 0 : Number(match[2].replace(",", ".")) } : null;
}
function adjustedPrice(basePrice, percent) {
  if (!Number.isSafeInteger(basePrice) || basePrice < 0 || !Number.isFinite(percent) || percent < -100 || percent > 1e4 || Math.abs(percent * 100 - Math.round(percent * 100)) > 1e-5) throw Error("EP-Anpassung muss zwischen \u2212100 % und +10.000 % liegen und h\xF6chstens zwei Nachkommastellen haben.");
  const result = Number((BigInt(basePrice) * BigInt(1e4 + Math.round(percent * 100)) + BigInt(5e3)) / BigInt(1e4));
  if (!Number.isSafeInteger(result)) throw Error("Der angepasste EP ist zu gro\xDF.");
  return result;
}
function lineAdjustment(line, remark = line.remark, requested) {
  const trigger = remarkAdjustment(remark), basePrice = line.basePrice ?? line.price;
  if (!trigger) return { ...line, remark, price: basePrice, ...line.basePrice !== void 0 ? { basePrice, priceAdjustment: 0 } : {} };
  const percent = requested === void 0 ? trigger.suggested === void 0 ? void 0 : trigger.sign * trigger.suggested : trigger.sign * Math.abs(requested);
  return { ...line, remark, basePrice, priceAdjustment: percent, price: previewPrice(basePrice, percent ?? 0) };
}
function changeLineRemark(line, remark) {
  const before = remarkAdjustment(line.remark), next = remarkAdjustment(remark), requested = next?.suggested !== void 0 && (before?.suggested !== next.suggested || line.priceAdjustment === void 0) ? next.suggested : line.priceAdjustment;
  return lineAdjustment(line, remark, requested);
}
function percentRemark(remark, magnitude) {
  const trigger = remarkAdjustment(remark);
  if (!trigger) return remark;
  if (magnitude === void 0) return remark.replace(/^\s*[+\-−–]\s*(?:\d+(?:[.,]\d+)?\s*%\s*)?/, trigger.sign > 0 ? "+ " : "\u2212 ");
  const prefix = (trigger.sign > 0 ? "+" : "\u2212") + " " + String(magnitude).replace(".", ",") + " % ";
  return remark.replace(/^\s*[+\-−–]\s*(?:\d+(?:[.,]\d+)?\s*%\s*)?/, prefix);
}
function adjustmentMissing(line) {
  if (!remarkAdjustment(line.remark)) return false;
  if (line.priceAdjustment === void 0) return true;
  try {
    adjustedPrice(line.basePrice ?? line.price, line.priceAdjustment);
    return false;
  } catch {
    return true;
  }
}
function previewPrice(basePrice, percent) {
  try {
    return adjustedPrice(basePrice, percent);
  } catch {
    return basePrice;
  }
}
export {
  adjustedPrice,
  adjustmentMissing,
  changeLineRemark,
  lineAdjustment,
  percentRemark,
  remarkAdjustment
};
