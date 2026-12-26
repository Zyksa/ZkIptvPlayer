<template>
  <nav ref="nav" class="settings-nav" aria-label="Sections des réglages">
    <button
      v-for="{ id, label } in sections"
      :key="id"
      type="button"
      class="ui-item"
      :data-section="id"
      :aria-current="id === current ? 'true' : undefined"
      @click="open(id)"
    >
      {{ label }}
    </button>
  </nav>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useScrollContainer } from '@/composables/useScrollContainer'

const props = defineProps<{ sections: readonly { id: string; label: string }[] }>()

const container = useScrollContainer()
const nav = useTemplateRef('nav')
const current = ref(props.sections[0]?.id)
/** Where the last click led. The last sections are too short to reach the top: their position does not name them. */
let chosenAt: number | null = null

const elementOf = (id: string) => document.getElementById(`reglages-${id}`)

function open(id: string) {
  const main = container.element.value
  const section = elementOf(id)
  if (!main || !section) return
  section.scrollIntoView({ block: 'start' })
  section.querySelector('h2')?.focus({ preventScroll: true })
  chosenAt = main.scrollTop
  current.value = id
}

function follow() {
  const main = container.element.value
  if (!main) return
  if (chosenAt !== null && Math.abs(main.scrollTop - chosenAt) < 2) return
  chosenAt = null
  const isAtEnd = main.scrollTop > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 1
  const line = main.getBoundingClientRect().top + main.clientHeight / 3
  const passed = isAtEnd
    ? props.sections
    : props.sections.filter(({ id }) => (elementOf(id)?.getBoundingClientRect().top ?? Infinity) <= line)
  current.value = (passed.at(-1) ?? props.sections[0])?.id
}

// On a narrow screen, the bar itself scrolls.
watch(current, async (id) => {
  await nextTick()
  const item = nav.value?.querySelector<HTMLElement>(`[data-section="${id}"]`)
  if (nav.value && item) nav.value.scrollLeft = item.offsetLeft - (nav.value.clientWidth - item.offsetWidth) / 2
})

let main: HTMLElement | null = null
onMounted(() => {
  main = container.element.value
  main?.addEventListener('scroll', follow, { passive: true })
})
onBeforeUnmount(() => main?.removeEventListener('scroll', follow))
</script>
