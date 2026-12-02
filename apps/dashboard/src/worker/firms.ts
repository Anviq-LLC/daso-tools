// Firm names of sub reports are free text. They are resolved against everything that names a firm:
// the Dashboard's own aliases, the planning tool's contractors and the Nachunternehmer tool's firms and aliases.
import { readOnly, type Env } from './auth.ts';
import { resolveFirm } from '../calc/extract.ts';
import type { NuFirm } from '../../../montageplanung/lib/nu-firms.ts';

export type FirmDirectory = { contractors: string[]; aliases: Record<string, string>; nuFirms: NuFirm[] };

async function nuFirms(env: Env): Promise<NuFirm[]> {
  if (!env.NU_DB) return [];
  try {
    const rows = (await readOnly(env.NU_DB).prepare('SELECT name, aliases FROM nu_firms WHERE archived = 0').all<{ name: string; aliases: string }>()).results;
    return rows.map((r) => {
      let aliases: unknown = [];
      try { aliases = JSON.parse(r.aliases || '[]'); } catch { /* a broken alias list counts as empty */ }
      return { name: r.name, aliases: Array.isArray(aliases) ? aliases.filter((a): a is string => typeof a === 'string') : [] };
    });
  } catch {
    return []; // the Nachunternehmer tool is optional
  }
}

export async function loadFirmDirectory(env: Env): Promise<FirmDirectory> {
  const [contractors, aliasRows, nu] = await Promise.all([
    Promise.resolve().then(() => env.PLAN.prepare("SELECT name FROM resources WHERE kind = 'contractor'").all<{ name: string }>()).then((r) => r.results.map((c) => c.name), () => [] as string[]),
    env.DB.prepare('SELECT alias, canonical FROM sub_alias').all<{ alias: string; canonical: string }>().then((r) => r.results),
    nuFirms(env),
  ]);
  return { contractors, aliases: Object.fromEntries(aliasRows.map((a) => [a.alias, a.canonical])), nuFirms: nu };
}

export const resolveWith = (dir: FirmDirectory, raw: string) => resolveFirm(raw, dir.contractors, dir.aliases, dir.nuFirms);

// All firm names a user may pick as the target of an alias.
export const knownFirmNames = (dir: FirmDirectory) => [...new Set([...dir.contractors, ...dir.nuFirms.map((f) => f.name)])];
