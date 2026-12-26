/** Compares "2.1.0" with "2.0.3". A preview such as "2.1.0-beta" counts as the version it prepares. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const [next, now] = [candidate, current].map((version) => version.split('-')[0].split('.').map(Number))
  for (let index = 0; index < 3; index++) {
    const difference = (next[index] || 0) - (now[index] || 0)
    if (difference !== 0) return difference > 0
  }
  return false
}
