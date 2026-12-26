import { provide, shallowReactive, shallowRef, watch, type ShallowRef } from 'vue'
import { START_LOCATION, routeLocationKey, useRouter, type RouteLocationNormalizedLoaded } from 'vue-router'

/**
 * Route of the screen behind the player. While the player is open, the address is `#/lecture` but the
 * screen stays as it is: a series is still on its season when the episode ends. `useRoute()` gives
 * this route to every screen.
 */
export function provideScreenRoute(): Readonly<ShallowRef<RouteLocationNormalizedLoaded>> {
  const { currentRoute } = useRouter()
  const screen = shallowRef(currentRoute.value)
  watch(currentRoute, (next) => {
    if (next.name !== 'player') screen.value = next
  }, { flush: 'sync' })

  // Same shape as what vue-router provides: one getter per field.
  const route = {} as RouteLocationNormalizedLoaded
  for (const field of Object.keys(START_LOCATION)) {
    Object.defineProperty(route, field, { get: () => screen.value[field as keyof RouteLocationNormalizedLoaded], enumerable: true })
  }
  provide(routeLocationKey, shallowReactive(route))
  return screen
}
