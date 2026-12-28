// finalX (OU-14): the cook's note travels in its own field instead of inside the customer's name.
// SERVER CHANGE NEEDED: store `customerNote` on the order and return it in kitchen-queue / sales.
// Until the server is updated, set LEGACY_NOTE_IN_NAME = true so notes are not lost.
export const LEGACY_NOTE_IN_NAME = false;

export function buildCustomerFields(name: string, note: string) {
  const cleanName = name.trim();
  const cleanNote = note.trim();
  return {
    customerName: LEGACY_NOTE_IN_NAME && cleanNote ? `${cleanName} [Note: ${cleanNote}]` : cleanName,
    ...(cleanNote ? { customerNote: cleanNote } : {}),
  };
}

/** Reads both the new field and the old "Name [Note: …]" format, so old orders still display cleanly. */
export function splitNameAndNote(customerName?: string | null, customerNote?: string | null) {
  const raw = String(customerName || '');
  const m = raw.match(/^(.*?)\s*\[Note:\s*([\s\S]*?)\]\s*$/);
  const name = (m ? m[1] : raw).trim();
  const note = (customerNote || (m ? m[2] : '') || '').trim();
  return { name, note };
}
