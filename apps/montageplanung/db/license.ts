import { db, type CurrentUser } from './raw';
import { licenseDue, mustHaveLicense } from '@/lib/license';

// True while a person who must hand in a licence has not done so yet. Checked before any data is served.
export async function licenseBlocked(user: CurrentUser) {
  if (!licenseDue() || !mustHaveLicense(user.accessRole, user.resourceId)) return false;
  return !(await db().prepare('SELECT 1 AS x FROM licenses WHERE resource_id=?').bind(user.resourceId).first());
}
