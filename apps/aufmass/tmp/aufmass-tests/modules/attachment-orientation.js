import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/attachment-orientation.ts
function jpegOrientation(bytes) {
  const view = new DataView(bytes);
  if (view.byteLength < 4 || view.getUint16(0) !== 65496) return 1;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 255) break;
    const marker = view.getUint8(offset + 1);
    offset += 2;
    if (marker === 218 || marker === 217) break;
    if (marker === 1 || marker >= 208 && marker <= 215) continue;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) break;
    if (marker === 225 && length >= 16 && view.getUint32(offset + 2) === 1165519206 && view.getUint16(offset + 6) === 0) {
      const base = offset + 8, little = view.getUint16(base) === 18761;
      if (!little && view.getUint16(base) !== 19789) return 1;
      const get16 = (n) => view.getUint16(n, little), get32 = (n) => view.getUint32(n, little);
      try {
        if (get16(base + 2) !== 42) return 1;
        const ifd = base + get32(base + 4), count = get16(ifd);
        for (let i = 0; i < count; i++) {
          const entry = ifd + 2 + i * 12;
          if (entry + 12 > offset + length) return 1;
          if (get16(entry) === 274 && get16(entry + 2) === 3 && get32(entry + 4) === 1) {
            const value = get16(entry + 8);
            return value >= 1 && value <= 8 ? value : 1;
          }
        }
      } catch {
        return 1;
      }
    }
    offset += length;
  }
  return 1;
}
function imagePlacement(width, height, orientation, maxWidth, maxHeight) {
  const swapped = orientation >= 5, scale = Math.min(maxWidth / (swapped ? height : width), maxHeight / (swapped ? width : height)), w = width * scale, h = height * scale;
  return { width: swapped ? h : w, height: swapped ? w : h, rawWidth: w, rawHeight: h };
}
function imageTransform(w, h, orientation) {
  return { 1: { x: 0, y: 0, width: w, height: h, angle: 0 }, 2: { x: w, y: 0, width: -w, height: h, angle: 0 }, 3: { x: w, y: h, width: -w, height: -h, angle: 0 }, 4: { x: 0, y: h, width: w, height: -h, angle: 0 }, 5: { x: h, y: w, width: -w, height: h, angle: 90 }, 6: { x: 0, y: w, width: w, height: h, angle: 270 }, 7: { x: 0, y: 0, width: w, height: -h, angle: 90 }, 8: { x: h, y: 0, width: w, height: h, angle: 90 } }[orientation] || { x: 0, y: 0, width: w, height: h, angle: 0 };
}
function textReadingRotation(items, fallback) {
  const counts = /* @__PURE__ */ new Map();
  let total = 0;
  for (const item of items) {
    const count = item.str.replace(/\s/g, "").length;
    if (!count) continue;
    total += count;
    const angle = Math.atan2(item.transform[1], item.transform[0]) * 180 / Math.PI, nearest = Math.round(angle / 90) * 90;
    if (Math.abs(angle - nearest) > 15) continue;
    const rotation = (nearest % 360 + 360) % 360;
    counts.set(rotation, (counts.get(rotation) || 0) + count);
  }
  const winner = [...counts].sort((a, b) => b[1] - a[1])[0];
  return winner && winner[1] >= 15 && winner[1] / Math.max(1, total) >= 0.65 ? winner[0] : fallback;
}
function normalizeRotation(degrees) {
  return (degrees % 360 + 360) % 360;
}
function detectedRotation(data) {
  return data.orientation_degrees !== null && [0, 90, 180, 270].includes(data.orientation_degrees) && data.orientation_confidence !== null && data.orientation_confidence >= 15 ? data.orientation_degrees : null;
}
export {
  detectedRotation,
  imagePlacement,
  imageTransform,
  jpegOrientation,
  normalizeRotation,
  textReadingRotation
};
