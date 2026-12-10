import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/business.ts
function parseDecimal(value) {
  if (typeof value === "number") return value;
  let s = String(value ?? "").trim().replace(/\s|€|EUR/gi, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return Number(s);
}

// lib/manual-positions.ts
var positionNumberKey = (value) => value.trim().normalize("NFKC").toLocaleLowerCase("de-DE");
function manualPositionDetails(input, positions) {
  if (!input || typeof input !== "object") throw Error("Bitte die Positionsdetails eintragen.");
  const v = input;
  const text = (value, label, max, required = false) => {
    const s = typeof value === "string" ? value.trim() : "";
    if (required && !s) throw Error(label + " fehlt.");
    if (s.length > max) throw Error(label + " darf h\xF6chstens " + max + " Zeichen enthalten.");
    return s;
  };
  const number = text(v.number, "Positionsnummer", 80, true), description = text(v.description, "Bezeichnung", 3e3, true), unit = text(v.unit, "Einheit", 30, true), longText = text(v.longText, "Langtext", 12e3);
  if (/[\r\n\t]/.test(number) || /[\r\n\t]/.test(unit)) throw Error("Positionsnummer und Einheit m\xFCssen einzeilig sein.");
  if (positions.some((p) => positionNumberKey(p.number) === positionNumberKey(number))) throw Error("Die Positionsnummer " + number + " ist bereits im Projekt vorhanden. Bitte eine andere Nummer verwenden.");
  if (typeof v.price !== "number" || !Number.isSafeInteger(v.price) || v.price < 0 || v.price > 1e12) throw Error("Bitte einen g\xFCltigen EP gr\xF6\xDFer oder gleich 0 eintragen.");
  const planned = v.planned ?? null;
  if (planned !== null && (typeof planned !== "number" || !Number.isFinite(planned) || planned < 0 || planned > 1e8 || Math.abs(planned * 1e4 - Math.round(planned * 1e4)) > 1e-3)) throw Error("Die LV-Menge muss zwischen 0 und 100.000.000 liegen und darf h\xF6chstens vier Nachkommastellen haben.");
  return { number, description, unit, price: v.price, longText, planned };
}
function positionFormDetails(form, positions) {
  const price = parseDecimal(form.price);
  if (!form.price.trim() || !Number.isFinite(price) || price < 0 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-5) throw Error("Bitte einen EP in \u20AC mit h\xF6chstens zwei Nachkommastellen eintragen.");
  const planned = form.planned.trim() ? parseDecimal(form.planned) : null;
  return manualPositionDetails({ ...form, price: Math.round(price * 100), planned }, positions);
}
export {
  manualPositionDetails,
  positionFormDetails,
  positionNumberKey
};
