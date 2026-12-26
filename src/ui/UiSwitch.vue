<template>
  <label class="ui-choice" :class="$attrs.class" :style="($attrs.style as StyleValue)">
    <span class="ui-choice-text">
      <span :id="`${id}-label`" class="ui-choice-label">{{ label }}</span>
      <span v-if="help" :id="`${id}-help`" class="ui-choice-help">{{ help }}</span>
    </span>
    <input
      v-bind="controlAttrs"
      v-model="model"
      type="checkbox"
      role="switch"
      class="ui-switch-control"
      :aria-labelledby="`${id}-label`"
      :aria-describedby="help ? `${id}-help` : undefined"
    >
  </label>
</template>

<script setup lang="ts">
// A setting that applies at once. Inside a form that is validated later, use UiCheckbox.
import { computed, useAttrs, useId, type StyleValue } from 'vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string; help?: string }>()

const model = defineModel<boolean>({ default: false })
const attrs = useAttrs()
const id = useId()
const controlAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
</script>
