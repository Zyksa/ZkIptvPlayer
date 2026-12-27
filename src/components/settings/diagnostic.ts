// What helps to understand a problem. Meant to be posted in public: no login, no address of any kind.
import type { Account, AccountStatus, AppError, CatalogSection, Preferences, SectionKind, VlcCheck } from '@/contracts'
import { formatMoment } from '@/components/shell/catalog-update'

export interface DiagnosticInput {
  version: string
  /** null while unknown. */
  vlc: VlcCheck | null
  account: Account
  status: AccountStatus | null
  sections: Record<SectionKind, CatalogSection | null>
  updatedAt: number | null
  errors: readonly (AppError | null)[]
  preferences: Pick<Preferences, 'bufferLevel' | 'hardwareDecoding' | 'autoPlayNext'>
  userAgent: string
}

export const BUFFER_LABELS: Record<Preferences['bufferLevel'], string> = {
  short: 'Courte', normal: 'Normale', long: 'Longue', very_long: 'Très longue',
}
export const STATUS_LABELS: Record<AccountStatus['status'], string> = {
  active: 'Actif', expired: 'Expiré', disabled: 'Désactivé', unknown: 'Non indiqué par le fournisseur',
}

const count = new Intl.NumberFormat('fr-FR')

export function isEncrypted(account: Account): boolean {
  return (account.kind === 'xtream' ? account.server : account.origin).startsWith('https:')
}

function describeCatalog(sections: DiagnosticInput['sections']): string {
  const names = { live: 'chaînes', movie: 'films', series: 'séries' }
  return (['live', 'movie', 'series'] as const)
    .map((kind) => `${sections[kind] ? count.format(sections[kind].items.length) : '?'} ${names[kind]}`)
    .join(', ')
}

function describeVlc(check: VlcCheck | null): string {
  if (!check) return 'Vérification…'
  if (!check.installed) return 'Introuvable'
  return check.version ? `Prêt, version ${check.version}` : 'Prêt, version inconnue'
}

export function describeDiagnostic(input: DiagnosticInput): { label: string; value: string }[] {
  const { account, status, preferences } = input
  const errors = input.errors.filter((error) => error !== null)
  const catalog = describeCatalog(input.sections)
  return [
    { label: 'ZkPlayer', value: input.version },
    { label: 'VLC', value: describeVlc(input.vlc) },
    { label: 'Compte', value: account.kind === 'm3u' ? 'Playlist' : `Xtream, état : ${status ? STATUS_LABELS[status.status].toLowerCase() : 'inconnu'}` },
    { label: 'Connexion chiffrée', value: isEncrypted(account) ? 'Oui' : 'Non' },
    { label: 'Catalogue', value: input.updatedAt === null ? catalog : `${catalog}, le ${formatMoment(input.updatedAt)}` },
    { label: 'Réserve de lecture', value: BUFFER_LABELS[preferences.bufferLevel] },
    { label: 'Carte graphique', value: preferences.hardwareDecoding ? 'Utilisée' : 'Non utilisée' },
    { label: 'Erreurs en cours', value: errors.map(({ code, status: http }) => (http ? `${code} ${http}` : code)).join(', ') || 'Aucune' },
    { label: 'Navigateur', value: input.userAgent },
  ]
}
