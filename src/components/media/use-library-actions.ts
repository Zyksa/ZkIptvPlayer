import type { SavedMedia } from '@/contracts'
import { MAX_FAVORITES } from '@/storage'
import { useLibraryStore } from '@/stores/library'
import { useToast } from '@/ui'
import { shortTitle } from './describe'

/** The account was removed from another window: there is nowhere left to save anything. */
const ACCOUNT_GONE = "Ce compte n'est plus enregistré ici. Rien n'a été modifié."

/** Why a folder could not be created or renamed. */
export const FOLDER_ERROR = {
  empty: 'Donnez un nom au dossier.',
  duplicate: 'Vous avez déjà un dossier de ce nom.',
  gone: ACCOUNT_GONE,
}

/** Adds to the favourites, or removes from them, and says so. */
export function useFavoriteToggle(): (media: SavedMedia) => void {
  const library = useLibraryStore()
  const toast = useToast()
  return (media) => {
    const result = library.toggleFavorite(media)
    if (result.ok) {
      toast.undo(`${result.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris'} : ${shortTitle(media)}`, result.undo)
      return
    }
    toast.show({
      tone: 'error',
      message: result.reason === 'gone'
        ? ACCOUNT_GONE
        : `Vous avez atteint la limite de ${MAX_FAVORITES.toLocaleString('fr-FR')} favoris. Retirez-en un pour ajouter celui-ci.`,
    })
  }
}
