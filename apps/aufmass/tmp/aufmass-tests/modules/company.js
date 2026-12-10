import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/company.ts
var COMPANY_ID = "daso:company-profile";
var companyFields = ["name", "street", "postalCode", "city", "country", "phone", "email", "website", "taxNumber", "vatId", "registerCourt", "registerNumber", "managingDirector", "bankName", "iban", "bic"];
var defaultCompany = () => ({ id: COMPANY_ID, name: "Daso L\xFCftungsbau", street: "", postalCode: "", city: "", country: "", phone: "", email: "", website: "", taxNumber: "", vatId: "", registerCourt: "", registerNumber: "", managingDirector: "", bankName: "", iban: "", bic: "", token: "initial", updatedAt: "" });
function validateCompany(input) {
  if (!input || typeof input !== "object") throw Error("Firmenangaben fehlen.");
  const result = defaultCompany();
  for (const key of companyFields) {
    const raw = input[key];
    if (typeof raw !== "string" || raw.length > 300 || /[\u0000-\u001f]/.test(raw)) throw Error("Bitte die Firmenangaben pr\xFCfen.");
    result[key] = raw.trim();
  }
  if (!result.name) throw Error("Firmenname fehlt.");
  if (result.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(result.email)) throw Error("Firmen-E-Mail pr\xFCfen.");
  if (result.website && !/^https?:\/\//i.test(result.website)) result.website = "https://" + result.website;
  return result;
}
function companyAddress(company) {
  return [company.street, [company.postalCode, company.city].filter(Boolean).join(" "), company.country].filter(Boolean);
}
function companyColumns(company) {
  return [
    [company.name, ...companyAddress(company)],
    [company.phone ? "Telefon: " + company.phone : "", company.email, company.website].filter(Boolean),
    [company.managingDirector ? "Gesch\xE4ftsf\xFChrung: " + company.managingDirector : "", company.taxNumber ? "Steuernr.: " + company.taxNumber : "", company.vatId ? "USt-IdNr.: " + company.vatId : "", [company.registerCourt, company.registerNumber].filter(Boolean).join(" \xB7 ")].filter(Boolean),
    [company.bankName, company.iban ? "IBAN: " + company.iban : "", company.bic ? "BIC: " + company.bic : ""].filter(Boolean)
  ].filter((lines) => lines.length);
}
function companySignature(company) {
  if (!company) return "";
  return companyColumns(company).map((lines) => lines.join("\n")).join("\n\n");
}
export {
  COMPANY_ID,
  companyAddress,
  companyColumns,
  companyFields,
  companySignature,
  defaultCompany,
  validateCompany
};
