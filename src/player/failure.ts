import { errorMessage } from '@/domain/messages'
import type { PlayerFailure, PlayerSource } from './types'

/** Texts of the failure screen, without technical terms. */
export function describeFailure({ code, status }: PlayerFailure, kind: PlayerSource['kind']): { title: string; message: string } {
  const it = kind === 'live' ? 'Cette chaîne' : 'Cette vidéo'
  switch (code) {
    case 'timeout':
    case 'network':
      return { title: `${it} ne répond pas`, message: "Le serveur n'envoie pas d'image. Réessayez dans quelques minutes." }
    case 'http':
      if (status === 404) return { title: `${it} est introuvable`, message: 'Votre fournisseur ne la propose plus. Actualisez le catalogue pour retirer les anciens titres.' }
      if (status === 401 || status === 403) return {
        title: 'Votre fournisseur refuse la lecture',
        message: "Vérifiez que l'abonnement est actif et qu'aucun autre appareil ne l'utilise en ce moment.",
      }
      return { title: `${it} ne répond pas`, message: 'Le serveur a renvoyé une erreur. Réessayez dans quelques minutes.' }
    case 'unsupported':
    case 'decode':
      return { title: `${it} ne peut pas être lue ici`, message: "Son format n'est pas pris en charge. Ouvrez-la dans VLC." }
    case 'ffmpeg_missing':
      return { title: "Le lecteur n'est pas prêt", message: "Tant qu'il n'est pas préparé, beaucoup de vidéos ne s'ouvrent pas ici. Préparez-le, ou ouvrez celle-ci dans VLC." }
    case 'invalid_url':
      return { title: `${it} ne peut pas être lue ici`, message: "Son adresse n'est pas prise en charge. Ouvrez-la dans VLC." }
    default:
      return { title: "La lecture n'a pas démarré", message: errorMessage(code) }
  }
}
