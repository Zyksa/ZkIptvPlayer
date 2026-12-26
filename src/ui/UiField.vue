<template>
  <div class="ui-field" :class="$attrs.class" :style="($attrs.style as StyleValue)">
    <label :for="id" class="ui-field-label" :class="{ 'sr-only': hideLabel }">
      {{ label }}
      <span v-if="optional" class="ui-field-optional">(facultatif)</span>
    </label>
    <div class="ui-field-box" :data-invalid="error ? '' : undefined">
      <span v-if="$slots.leading" class="ui-field-leading" aria-hidden="true"><slot name="leading" /></span>
      <textarea
        v-if="multiline"
        v-bind="controlAttrs"
        :id="id"
        ref="control"
        v-model="model"
        class="ui-field-control"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
      />
      <input
        v-else
        v-bind="controlAttrs"
        :id="id"
        ref="control"
        v-model="model"
        class="ui-field-control"
        :type="type"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
      >
      <span v-if="$slots.trailing || showClear" class="ui-field-trailing">
        <UiIconButton v-if="showClear" label="Effacer" @click="clear"><X aria-hidden="true" /></UiIconButton>
        <slot name="trailing" />
      </span>
    </div>
    <p v-if="help" :id="`${id}-help`" class="ui-field-help">{{ help }}</p>
    <!-- Always present: a region created together with its text is often not announced. -->
    <div :id="`${id}-error`" aria-live="polite">
      <p v-if="error" class="ui-field-error"><CircleAlert aria-hidden="true" />{{ error }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, useAttrs, useId, useTemplateRef, type StyleValue } from 'vue'
import { CircleAlert, X } from 'lucide-vue-next'
import UiIconButton from './UiIconButton.vue'

// name, autocomplete, placeholder, disabled, readonly, required, inputmode and
// listeners such as @keydown are plain attributes: they go to the control itself.
defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  label: string
  /** Keeps the label for screen readers only, when the context already says it. */
  hideLabel?: boolean
  type?: 'text' | 'search' | 'url' | 'password'
  /** Several lines, for a pasted message. */
  multiline?: boolean
  help?: string
  error?: string | null
  /** Writes "(facultatif)" after the label. */
  optional?: boolean
  /** Shows "Effacer" as soon as there is some text. */
  clearable?: boolean
}>(), { type: 'text' })

const emit = defineEmits<{ clear: [] }>()
defineSlots<{ leading?(): unknown; trailing?(): unknown }>()

const model = defineModel<string>({ default: '' })
const attrs = useAttrs()
const id = useId()
const control = useTemplateRef<HTMLInputElement | HTMLTextAreaElement>('control')

const controlAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
const showClear = computed(() => props.clearable && model.value !== '')
const describedBy = computed(() =>
  [props.error && `${id}-error`, props.help && `${id}-help`].filter(Boolean).join(' ') || undefined)

function focus() {
  control.value?.focus()
}

function clear() {
  model.value = ''
  emit('clear')
  focus()
}

defineExpose({ focus, select: () => control.value?.select() })
</script>
