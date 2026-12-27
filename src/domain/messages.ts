import { AppError, type AppErrorCode } from '@/contracts'

const NO_ANSWER = "Le serveur ne répond pas. Vérifiez l'adresse, le port et votre connexion."

const MESSAGES: Record<AppErrorCode, string> = {
  invalid_url: "Cette adresse n'est pas valide.",
  unreachable: NO_ANSWER,
  timeout: NO_ANSWER,
  cancelled: 'Le chargement a été annulé. Vous pouvez le relancer.',
  http: 'Le serveur a renvoyé une erreur. Réessayez dans quelques minutes.',
  bad_credentials: 'Identifiant ou mot de passe incorrect.',
  expired: 'Votre abonnement a expiré. Contactez votre fournisseur.',
  disabled: 'Ce compte est désactivé. Contactez votre fournisseur.',
  not_iptv: 'Cette adresse ne correspond pas à un serveur IPTV.',
  empty_playlist: 'Cette playlist est vide ou illisible.',
  too_large: 'Le fichier reçu est trop volumineux. Demandez une playlist plus légère à votre fournisseur.',
  server_stopped: 'ZkPlayer est arrêté. Relancez-le depuis son icône, puis réessayez.',
  vlc_not_found: "VLC n'est pas installé sur cet ordinateur. Installez-le, puis réessayez.",
  vlc_failed: "VLC n'a pas pu s'ouvrir. Fermez-le s'il est déjà lancé, puis réessayez.",
  not_in_playlist: "Ce contenu n'est plus dans votre playlist. Actualisez le catalogue ou choisissez-en un autre.",
  storage_full: "L'espace de stockage est plein ou bloqué. Libérez de la place, puis réessayez.",
  unknown: "Quelque chose n'a pas fonctionné. Réessayez.",
}

/** Text to show for an error of any origin. Never contains technical details. */
export function errorMessage(error: unknown): string {
  const code = error instanceof AppError ? error.code : error
  return typeof code === 'string' && Object.hasOwn(MESSAGES, code) ? MESSAGES[code as AppErrorCode] : MESSAGES.unknown
}
