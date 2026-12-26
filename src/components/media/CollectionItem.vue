<template>
  <li :data-index="index" :aria-setsize="total" :aria-posinset="index + 1"><slot /></li>
</template>

<script setup lang="ts">
// Internal to VirtualCollection and MediaRail.
import { provideItemTabindex } from './item-focus'

const props = defineProps<{ index: number; total: number; tabStop: boolean }>()
defineSlots<{ default(): unknown }>()

provideItemTabindex(() => props.tabStop)
</script>
