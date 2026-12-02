// With the Mitarbeiter tool in charge, access roles of employees are assigned there, so the access panel here must not change them.
// existing: the current access role of that employee's login, or null when there is none yet. New logins start as 'monteur'.
export function accessRoleLocked(master: boolean, isEmployeeLogin: boolean, existing: string | null, requested: string): boolean {
  if (!master || !isEmployeeLogin) return false
  return requested !== (existing ?? 'monteur')
}
