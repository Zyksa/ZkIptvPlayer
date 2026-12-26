<template>
  <UiField
    ref="field"
    v-model="model"
    :label="label"
    :help="help"
    :error="error"
    :type="visible ? 'text' : 'password'"
    autocomplete="current-password"
    autocapitalize="off"
    spellcheck="false"
  >
    <template #trailing>
      <UiButton
        variant="quiet"
        :aria-label="visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'"
        @click="visible = !visible"
      >
        {{ visible ? 'Masquer' : 'Afficher' }}
      </UiButton>
    </template>
  </UiField>
</template>

<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'

withDefaults(defineProps<{
  label?: string
  help?: string
  error?: string | null
}>(), { label: 'Mot de passe' })

const model = defineModel<string>({ default: '' })
const visible = ref(false)
const field = useTemplateRef('field')

defineExpose({ focus: () => field.value?.focus() })
</script>
