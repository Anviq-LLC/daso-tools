export const LICENSE_FROM = '2027-01-01';
export const LICENSE_STATUS = ['scanned', 'surrendered', 'none', 'lost'] as const;
export type LicenseStatus = (typeof LICENSE_STATUS)[number];
export const LICENSE_LABEL: Record<LicenseStatus | 'missing', string> = {
  scanned: 'Hochgeladen',
  surrendered: 'Führerschein abgegeben',
  none: 'Besitzt keinen Führerschein',
  lost: 'Führerschein verloren',
  missing: 'Noch nichts abgegeben',
};
export const LICENSE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
export const LICENSE_MAX_BYTES = 10 * 1024 * 1024;
export const LICENSE_MAX_FILES = 4;

const berlinDay = (now: Date) => now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
export const licenseDue = (now = new Date()) => berlinDay(now) >= LICENSE_FROM;
// Monteure and Obermonteure must hand in their licence; Planer and Buchhaltung do not.
export const mustHaveLicense = (accessRole: string, resourceId: string | null) => !!resourceId && (accessRole === 'monteur' || accessRole === 'obermonteur');
