/** "48,2 Mo". */
export function formatMegabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mo`
}

/** "48,2 Mo sur 118,9 Mo", or only what was received when the total is unknown. */
export function formatDownload(received: number, total: number | null): string {
  return total ? `${formatMegabytes(received)} sur ${formatMegabytes(total)}` : `${formatMegabytes(received)} reçus`
}
