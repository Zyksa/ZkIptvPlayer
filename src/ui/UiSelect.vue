<template>
  <div class="ui-field" :class="$attrs.class" :style="($attrs.style as StyleValue)">
    <label :for="id" class="ui-field-label" :class="{ 'sr-only': hideLabel }">{{ label }}</label>
    <div class="ui-field-box">
      <select
        v-bind="controlAttrs"
        :id="id"
        v-model="model"
        class="ui-field-control ui-select-control"
        :aria-describedby="help ? `${id}-help` : undefined"
      >
        <option v-for="option in options" :key="option.value" :value="option.value" :disabled="option.disabled">
          {{ option.label }}
        </option>
      </select>
      <ChevronDown class="ui-select-arrow" aria-hidden="true" />
    </div>
    <p v-if="help" :id="`${id}-help`" class="ui-field-help">{{ help }}</p>
  </div>
</template>

<script setup lang="ts" generic="T extends string | number">
// The system's own list: it handles hundreds of folders, typing to search, touch and screen readers.
import { computed, useAttrs, useId, type StyleValue } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import type { SelectOption } from './types'

defineOptions({ inheritAttrs: false })
defineProps<{
  label: string
  hideLabel?: boolean
  options: readonly SelectOption<T>[]
  help?: string
}>()

const model = defineModel<T>({ required: true })
const attrs = useAttrs()
const id = useId()
const controlAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
</script>
