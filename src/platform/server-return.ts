import { readonly, ref } from 'vue'

const returns = ref(0)
let isLost = false

/**
 * Web mode: how many times the small server behind the page answered again after a failed call. To be
 * watched, to load what its absence left empty. Counts the shortest stops too, unlike the "stopped" banner.
 */
export const serverReturns = readonly(returns)

export function reportServer(isAnswering: boolean): void {
  if (isAnswering && isLost) returns.value++
  isLost = !isAnswering
}
