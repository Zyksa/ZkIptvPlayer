<template>
  <!-- Silent: the container says aria-busy="true", or a UiState announces the loading. -->
  <span aria-hidden="true">
    <span v-if="shape === 'poster'" class="ui-skeleton-lines">
      <span class="ui-skeleton aspect-[2/3]" />
      <span class="ui-skeleton h-3.5 w-4/5" />
    </span>
    <span v-else-if="shape === 'row'" class="ui-skeleton-row">
      <span class="ui-skeleton h-10 w-14 flex-none" />
      <span class="ui-skeleton-lines flex-1">
        <span class="ui-skeleton h-3.5 w-2/5" />
        <span class="ui-skeleton h-3 w-3/5" />
      </span>
    </span>
    <span v-else-if="shape === 'text'" class="ui-skeleton-lines">
      <span class="ui-skeleton h-3.5" />
      <span class="ui-skeleton h-3.5" />
      <span class="ui-skeleton h-3.5 w-3/5" />
    </span>
    <span v-else class="ui-skeleton h-full w-full" />
  </span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  /** poster: 2:3 with a title. row: a channel or an episode. text: three lines. block: fills its box. */
  shape?: 'poster' | 'row' | 'text' | 'block'
}>(), { shape: 'block' })
</script>
