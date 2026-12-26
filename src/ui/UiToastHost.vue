<template>
  <Teleport to="body">
    <div
      class="ui-toasts"
      data-ui-persistent
      @pointerenter="pauseToasts"
      @pointerleave="resumeToasts"
      @focusin="onFocusin"
      @focusout="resumeToasts"
    >
      <!-- Both regions exist from the start: a region created with its text is often not announced. -->
      <div v-for="tone in tones" :key="tone" class="ui-toast-region" :role="tone === 'error' ? 'alert' : 'status'">
        <TransitionGroup
          enter-active-class="ui-toast-active"
          leave-active-class="ui-toast-active"
          enter-from-class="ui-toast-hidden"
          leave-to-class="ui-toast-hidden"
        >
          <div v-for="toast in toasts.filter((item) => item.tone === tone)" :key="toast.id" class="ui-toast" :data-tone="tone">
            <p class="ui-toast-message">{{ toast.message }}</p>
            <UiButton
              v-if="toast.action"
              variant="secondary"
              :aria-keyshortcuts="toast.undoable ? 'Control+Z' : undefined"
              :title="toast.undoable ? 'Annuler (Ctrl+Z)' : undefined"
              @click="leave(() => runToastAction(toast))"
            >
              {{ toast.action.label }}
            </UiButton>
            <UiIconButton label="Fermer" @click="leave(() => useToast().dismiss(toast.id))"><X aria-hidden="true" /></UiIconButton>
          </div>
        </TransitionGroup>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
// Mounted once, in the shell.
import { onBeforeUnmount, onMounted } from 'vue'
import { X } from 'lucide-vue-next'
import UiButton from './UiButton.vue'
import UiIconButton from './UiIconButton.vue'
import { pauseToasts, resumeToasts, runToastAction, toasts, useToast } from './toast'

const tones = ['info', 'error'] as const
let cameFrom: HTMLElement | null = null

function onFocusin(event: FocusEvent) {
  pauseToasts()
  const host = event.currentTarget as HTMLElement
  const previous = event.relatedTarget
  if (previous instanceof HTMLElement && !host.contains(previous)) cameFrom = previous
}

/** The button disappears with its notification: give the focus back first. */
function leave(run: () => void) {
  if (cameFrom?.isConnected) cameFrom.focus()
  cameFrom = null
  run()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
  if (event.defaultPrevented) return
  // In a text field, Ctrl+Z belongs to the text.
  if ((event.target as HTMLElement).closest('input:not([type="checkbox"]), textarea, [contenteditable]')) return
  const last = [...toasts].reverse().find((toast) => toast.undoable)
  if (!last) return
  event.preventDefault()
  runToastAction(last)
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>
