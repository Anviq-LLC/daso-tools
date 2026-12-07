import { normalizeAssessment } from '../dist/assessment.mjs';

// Ratings live in their own row, so rating a worker never invalidates anyone's open copy of the main state.
// A stored rating wins over the copy that is still inside the main state.
export function withRatings(state, ratings) {
  if (!state) return state;
  return { ...state, workers: (state.workers || []).map((w) => (ratings[w.id] ? { ...w, assessment: ratings[w.id].assessment } : w)) };
}

// What an Obermonteur gets: names, companies, teams, ratings and what the weekly Stundenzettel needs
// (firm address, project rates, Bonus/Abzug). No documents, ID data, invoices, retentions or worker rates.
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
export function ratingsView(state) {
  const s = state || {};
  return {
    companies: (s.companies || []).map((c) => pick(c, ['id', 'name', 'aliases', 'address', 'archived', 'inactive'])),
    teams: (s.teams || []).map((t) => ({ id: t.id, companyId: t.companyId, name: t.name })),
    workers: (s.workers || []).map((w) => ({ id: w.id, companyId: w.companyId, teamId: w.teamId ?? null, name: w.name ?? '', role: w.role ?? '', assessment: w.assessment ?? null })),
    projectAgreements: (s.projectAgreements || []).map((a) => pick(a, ['id', 'companyId', 'projectId', 'project', 'allProjects', 'fitterRateCents', 'foremanRateCents'])),
    adjustments: s.adjustments || {}, weekEdits: s.weekEdits || {}, expectedCorrections: s.expectedCorrections || {},
    docs: [], rows: [], invoices: {}, approvals: {}, invoiceReviews: {}, retentionReleases: [], settings: { noticeDays: 14, nuMaster: !!s.settings?.nuMaster },
  };
}

export function setRating(ratings, state, id, assessment, email, at) {
  if (!(state.workers || []).some((w) => w.id === id)) throw Error('Mitarbeiter nicht gefunden.');
  return { ...ratings, [id]: { assessment: normalizeAssessment(assessment || {}), by: email, at } };
}
