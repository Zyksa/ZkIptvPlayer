<template>
  <UiBanner v-if="banner" :key="banner.message" :tone="banner.tone" :dismissible="!!banner.onDismiss" @dismiss="banner.onDismiss?.()">
    {{ banner.message }}
    <template v-if="banner.actions?.length" #actions>
      <template v-for="action in banner.actions" :key="action.label">
        <a v-if="action.href" class="ui-button" data-variant="secondary" data-size="md" :href="action.href" target="_blank" rel="noopener noreferrer">{{ action.label }}</a>
        <UiButton v-else :loading="action.loading" @click="action.run?.()">{{ action.label }}</UiButton>
      </template>
    </template>
  </UiBanner>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { UiBanner, UiButton } from '@/ui'
import { banners } from './banners'

const props = defineProps<{
  /** On the connection page, before any account is open. */
  outside?: boolean
}>()

const banner = computed(() => banners.value.find(({ onlyInside }) => !(props.outside && onlyInside)))
</script>
