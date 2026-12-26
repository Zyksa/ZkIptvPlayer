<template>
  <label class="ui-choice" :class="$attrs.class" :style="($attrs.style as StyleValue)">
    <input
      v-bind="controlAttrs"
      v-model="model"
      type="checkbox"
      class="ui-checkbox-control"
      :aria-labelledby="`${id}-label`"
      :aria-describedby="help ? `${id}-help` : undefined"
    >
    <span class="ui-choice-text">
      <span :id="`${id}-label`" class="ui-choice-label"><slot>{{ label }}</slot></span>
      <span v-if="help" :id="`${id}-help`" class="ui-choice-help">{{ help }}</span>
    </span>
  </label>
</template>

<script setup lang="ts">
import { computed, useAttrs, useId, type StyleValue } from 'vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label?: string; help?: string }>()
defineSlots<{ default?(): unknown }>()

const model = defineModel<boolean>({ default: false })
const attrs = useAttrs()
const id = useId()
const controlAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
</script>
