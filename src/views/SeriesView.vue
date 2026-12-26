<template>
  <CatalogScreen kind="series" :folder="folder" :sort="sort" />
</template>

<script setup lang="ts">
import type { SortOption } from '@/contracts'
import CatalogScreen from '@/components/catalog/CatalogScreen.vue'

defineProps<{ folder?: string; sort?: SortOption }>()
</script>
