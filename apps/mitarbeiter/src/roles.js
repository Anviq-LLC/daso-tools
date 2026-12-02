// Tool access roles live in the Einteilung `users` table (access_role). The job text in employees.role
// ("Monteur", "Büro", ...) is a separate thing: it says what someone does, this says what they may open.
export const ACCESS_ROLES = ['planer', 'obermonteur', 'monteur', 'buchhaltung'];
export const ACCESS_LABEL = { planer: 'Planer', obermonteur: 'Obermonteur', monteur: 'Monteur', buchhaltung: 'Buchhaltung' };

export function cleanAccessRole(v) {
  const role = String(v ?? '').trim().toLowerCase();
  if (!ACCESS_ROLES.includes(role)) throw new Error('Ungültige Zugriffsrolle.');
  return role;
}

// Only a hint for the form; the access role is never derived from the job text automatically.
export const suggestAccess = (jobRole) => (/obermonteur/i.test(jobRole || '') ? 'obermonteur' : 'monteur');

// The users row that belongs to an employee: linked by resource_id, else the unlinked row with the same email.
// conflict: the email is already used by a login that belongs to somebody else.
export function findLogin(users, employee) {
  const own = users.find((u) => u.resource_id === employee.id);
  if (own) return { user: own, conflict: false };
  const mail = String(employee.email || '').toLowerCase();
  const byMail = mail ? users.find((u) => String(u.email).toLowerCase() === mail) : null;
  if (!byMail) return { user: null, conflict: false };
  return byMail.resource_id ? { user: null, conflict: true } : { user: byMail, conflict: false };
}

// Guard rails, checked before the write. Returns [status, German message] or null when the change is fine.
export function roleGuard({ actorEmail, target, current, next }) {
  if (!target.email) return [400, 'Ohne E-Mail-Adresse kann keine Zugriffsrolle vergeben werden.'];
  if (target.archived_at) return [409, 'Archivierte Mitarbeiter haben keinen Zugang. Bitte zuerst wiederherstellen.'];
  if (current === 'planer' && next !== 'planer' && String(actorEmail).toLowerCase() === String(target.email).toLowerCase()) return [400, 'Die eigene Planer-Rolle kann nicht geändert werden.'];
  return null;
}
