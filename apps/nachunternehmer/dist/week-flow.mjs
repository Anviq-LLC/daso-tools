// Card colour: blue = überwiesen, green = Rechnung eingelesen, yellow = Stundenzettel erstellt.
export const weekStatus = ({ sheet, review, transfer }) => transfer || review?.paid ? 'paid' : review?.reviewed ? 'invoiced' : sheet ? 'sheet' : '';

// A second, different invoice must not replace one that is already paid.
export const replacesPaidInvoice = (old, sha256, transfer) => !!(old && (old.paid || transfer) && old.sha256 && sha256 !== old.sha256);
