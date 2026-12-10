import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/project-contacts.ts
var MAX_PROJECT_CONTACTS = 50;
var validEmail = (value) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
function projectContacts(project) {
  if (Array.isArray(project.contactPersons)) return project.contactPersons;
  const original = project.contacts || "";
  if (!original.trim()) return [];
  const rows = original.trim().split(/\r?\n/).filter((line) => line.trim()), parts = rows.map((line) => line.split("\xB7").map((value) => value.trim()));
  if (parts.length <= MAX_PROJECT_CONTACTS && parts.every((fields) => fields.length === 4 && (!fields[3] || validEmail(fields[3])))) return parts.map(([name, role, phone, email], index) => ({ id: "legacy-contact-" + (index + 1), name, role, phone, email }));
  return [{ id: "legacy-contact-notes", name: "", role: "", phone: "", email: "", legacyText: original }];
}
function contactText(contacts) {
  return contacts.map((contact) => {
    const fields = [contact.name, contact.role, contact.phone, contact.email];
    return [fields.some(Boolean) ? fields.join(" \xB7 ") : "", contact.legacyText || ""].filter(Boolean).join("\n");
  }).join("\n");
}
function validateProjectContacts(value) {
  if (value === void 0) return void 0;
  if (!Array.isArray(value) || value.length > MAX_PROJECT_CONTACTS) throw Error(`Bitte h\xF6chstens ${MAX_PROJECT_CONTACTS} weitere Ansprechpartner hinterlegen.`);
  const ids = /* @__PURE__ */ new Set();
  const field = (raw, max, label, multiline = false) => {
    if (raw === void 0) return "";
    if (typeof raw !== "string" || raw.length > max || !multiline && /[\r\n]/.test(raw)) throw Error(`Bitte ${label} beim Ansprechpartner pr\xFCfen (h\xF6chstens ${max} Zeichen).`);
    return multiline ? raw : raw.trim();
  };
  return value.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Ung\xFCltiger Ansprechpartner.");
    const row = raw, id = field(row.id, 100, "die Kennung");
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw Error("Ein Ansprechpartner wurde doppelt oder ohne g\xFCltige Kennung eingetragen.");
    ids.add(id);
    const name = field(row.name, 160, "den Namen"), role = field(row.role, 160, "die Funktion"), phone = field(row.phone, 100, "die Telefonnummer"), email = field(row.email, 320, "die E-Mail-Adresse"), legacyText = field(row.legacyText, 5e3, "die bisherigen Angaben", true);
    if (email && !validEmail(email)) throw Error("Bitte eine g\xFCltige E-Mail-Adresse beim Ansprechpartner eintragen.");
    return { id, name, role, phone, email, ...legacyText ? { legacyText } : {} };
  }).filter((contact) => contact.name || contact.role || contact.phone || contact.email || contact.legacyText?.trim());
}
export {
  MAX_PROJECT_CONTACTS,
  contactText,
  projectContacts,
  validateProjectContacts
};
