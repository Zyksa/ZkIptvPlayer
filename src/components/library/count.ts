const numbers = new Intl.NumberFormat('fr-FR')

/** "Vide", "1 élément", "12 éléments". */
export const countOf = (count: number) => (count === 0 ? 'Vide' : `${numbers.format(count)} élément${count > 1 ? 's' : ''}`)
