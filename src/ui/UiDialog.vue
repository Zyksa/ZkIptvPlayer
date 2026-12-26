<template>
  <Teleport to="body">
    <Transition
      enter-active-class="ui-overlay-active"
      leave-active-class="ui-overlay-active"
      enter-from-class="ui-overlay-hidden"
      leave-to-class="ui-overlay-hidden"
      @after-leave="emit('closed')"
    >
      <div
        v-if="open"
        ref="layer"
        class="ui-dialog-layer"
        @pointerdown="pressedOutside = $event.target === layer"
        @click.self="pressedOutside && requestClose()"
      >
        <div
          ref="panel"
          class="ui-dialog"
          :role="alert ? 'alertdialog' : 'dialog'"
          :data-size="size"
          :aria-labelledby="`${id}-title`"
          :aria-describedby="description ? `${id}-description` : undefined"
          tabindex="-1"
        >
          <div class="ui-dialog-header">
            <h2 :id="`${id}-title`" class="ui-dialog-title">{{ title }}</h2>
            <UiIconButton v-if="dismissible" label="Fermer" data-ui-dialog-close @click="requestClose">
              <X aria-hidden="true" />
            </UiIconButton>
          </div>
          <div
            ref="body"
            class="ui-dialog-body"
            :tabindex="scrollable ? 0 : undefined"
            :role="scrollable ? 'region' : undefined"
            :aria-labelledby="scrollable ? `${id}-title` : undefined"
          >
            <p v-if="description" :id="`${id}-description`" class="ui-dialog-description">{{ description }}</p>
            <slot />
          </div>
          <div v-if="$slots.footer" class="ui-dialog-footer">
            <slot name="footer" :close="requestClose" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
// Why not `showModal()`: see modal-layers.ts. What it means for the shell:
//   - the title bar carries `data-ui-persistent`, and <html> carries
//     `data-platform="desktop"`, which makes dialogs start below it;
//   - a shortcut listening on `window` ignores events already handled
//     (`event.defaultPrevented`) and checks `hasOpenDialog()`.
import { nextTick, onBeforeUnmount, onUpdated, ref, useId, useTemplateRef, watch } from 'vue'
import { X } from 'lucide-vue-next'
import UiIconButton from './UiIconButton.vue'
import { pushLayer, removeLayer, type ModalLayer } from './modal-layers'

const props = withDefaults(defineProps<{
  title: string
  /** Read out with the title when the dialog opens. */
  description?: string
  size?: 'sm' | 'md' | 'lg'
  /** false removes the close button, Escape and the click outside. Only for a step that cannot stop. */
  dismissible?: boolean
  /** The dialog interrupts to ask for a decision, such as a deletion. */
  alert?: boolean
}>(), { size: 'md', dismissible: true })

const open = defineModel<boolean>('open', { required: true })
/** `closed`: the closing transition is over, the content can be cleared. */
const emit = defineEmits<{ closed: [] }>()
defineSlots<{ default?(): unknown; footer?(props: { close: () => void }): unknown }>()

const FOCUSABLE = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex="0"]'

const id = useId()
const layer = useTemplateRef('layer')
const panel = useTemplateRef('panel')
const body = useTemplateRef('body')
const pressedOutside = ref(false)
const scrollable = ref(false)
let active: ModalLayer | null = null
let opener: HTMLElement | null = null

function requestClose() {
  if (props.dismissible) open.value = false
}

/** Long text with nothing to focus inside: the text itself must take the focus to be scrolled by keyboard. */
function updateScrollable() {
  const element = body.value
  scrollable.value = !!element && element.scrollHeight > element.clientHeight + 1 && !element.querySelector(FOCUSABLE)
}
onUpdated(updateScrollable)

function activate() {
  if (!layer.value || active) return
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  active = { element: layer.value, onEscape: requestClose }
  pushLayer(active)
  const candidates = [...panel.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []]
  const target = panel.value?.querySelector<HTMLElement>('[data-autofocus]')
    ?? candidates.find((element) => !element.hasAttribute('data-ui-dialog-close'))
    ?? panel.value
  target?.focus()
  updateScrollable()
}

function deactivate() {
  if (!active) return
  removeLayer(active)
  active = null
  // The opener may be gone: the folder has just been deleted.
  if (opener?.isConnected && opener !== document.body) opener.focus()
  else document.querySelector<HTMLElement>('main')?.focus()
  opener = null
}

watch(open, async (value) => {
  if (!value) return deactivate()
  await nextTick()
  activate()
}, { immediate: true, flush: 'post' })

onBeforeUnmount(deactivate)
</script>
