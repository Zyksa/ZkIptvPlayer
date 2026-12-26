<template>
  <div class="category-row">
    <button type="button" class="ui-item" :aria-current="isCurrent ? 'true' : undefined" :title="name" :tabindex="tabindex" @click="emit('choose')">
      <span class="ui-item-label">{{ name }}</span>
      <span class="ui-item-count">{{ count.toLocaleString('fr-FR') }}</span>
    </button>
    <UiIconButton
      v-if="visibility !== 'all'"
      class="category-row-hide"
      :label="visibility === 'visible' ? `Masquer ${name}` : `Réafficher ${name}`"
      :tabindex="tabindex"
      @click="emit('toggle')"
    >
      <component :is="visibility === 'visible' ? EyeOff : Eye" aria-hidden="true" />
    </UiIconButton>
  </div>
</template>

<script setup lang="ts">
// Internal to CategoryList.
import { Eye, EyeOff } from 'lucide-vue-next'
import { UiIconButton } from '@/ui'
import { useItemTabindex } from './item-focus'

defineProps<{
  name: string
  count: number
  isCurrent: boolean
  visibility: 'all' | 'visible' | 'hidden'
}>()
const emit = defineEmits<{ choose: []; toggle: [] }>()

const tabindex = useItemTabindex()
</script>
