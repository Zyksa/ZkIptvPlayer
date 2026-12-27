// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import UiButton from './UiButton.vue'
import UiDialog from './UiDialog.vue'
import UiMenu from './UiMenu.vue'
import { hasOpenDialog } from './modal-layers'

/** The application in miniature: a notification, a screen, and two dialogs that can stack. */
const Shell = defineComponent({
  components: { UiButton, UiDialog, UiMenu },
  props: { dismissible: { type: Boolean, default: true } },
  setup() {
    return {
      folder: ref(false), confirm: ref(false), confirmMounted: ref(true), late: ref(false), openerShown: ref(true),
      items: [{ id: 'delete', label: 'Supprimer' }],
    }
  },
  template: `
    <div id="shell">
      <header data-ui-persistent><button id="minimize">Réduire</button></header>
      <main tabindex="-1">
        <UiButton v-if="openerShown" id="opener" @click="folder = true">Nouveau dossier</UiButton>
      </main>
      <aside v-if="late">Nouvel écran</aside>
      <UiDialog v-if="confirmMounted" v-model:open="confirm" title="Supprimer Soirées ?" alert>
        <template #footer="{ close }"><UiButton id="cancel" @click="close">Annuler</UiButton></template>
      </UiDialog>
      <UiDialog v-model:open="folder" title="Nouveau dossier" description="Pour ranger films et chaînes." :dismissible="dismissible">
        <input id="name">
        <UiMenu label="Actions" :items="items" @select="confirm = true">
          <template #trigger="{ props }"><button id="menu" v-bind="props">Actions</button></template>
        </UiMenu>
      </UiDialog>
    </div>`,
})

let wrapper: ReturnType<typeof mount<typeof Shell>>

async function openFolder(props = {}) {
  wrapper = mount(Shell, { attachTo: document.body, props })
  await settle()
  const opener = document.querySelector<HTMLElement>('#opener')!
  opener.focus()
  opener.click()
  await settle()
}

// Also lets the clock move: Vue drops an event that is not newer than its listener.
const settle = async () => {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 2))
}
const find = (selector: string) => document.querySelector<HTMLElement>(selector)
const dialogs = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
const isInert = (selector: string) => !!find(selector)!.closest('[inert]')

async function press(key: string, target: Element | null = document.activeElement) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  ;(target ?? document.body).dispatchEvent(event)
  await settle()
  return event
}

afterEach(() => wrapper.unmount())

describe('UiDialog', () => {
  it('announces its title and description, and moves the focus to the first field', async () => {
    await openFolder()
    const dialog = dialogs()[0]
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe('Nouveau dossier')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toBe('Pour ranger films et chaînes.')
    expect(document.activeElement).toBe(find('#name'))
    expect(hasOpenDialog()).toBe(true)
  })

  it('puts the page out of reach but keeps the title bar usable', async () => {
    await openFolder()
    expect(isInert('main')).toBe(true)
    expect(isInert('#minimize')).toBe(false)
    expect(isInert('#name')).toBe(false)
  })

  it('also covers what appears behind it while it is open', async () => {
    await openFolder()
    wrapper.vm.late = true
    await settle()
    expect(isInert('aside')).toBe(true)
  })

  it('closes with Escape, frees the page and gives the focus back', async () => {
    await openFolder()
    const event = await press('Escape')
    expect(event.defaultPrevented).toBe(true)
    expect(wrapper.vm.folder).toBe(false)
    expect(document.querySelector('[inert]')).toBeNull()
    expect(document.activeElement).toBe(find('#opener'))
    expect(hasOpenDialog()).toBe(false)
  })

  it('closes on a click outside, not when a text selection ends there', async () => {
    await openFolder()
    const layer = find('.ui-dialog-layer')!
    find('#name')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    layer.click()
    await settle()
    expect(wrapper.vm.folder).toBe(true)

    layer.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    layer.click()
    await settle()
    expect(wrapper.vm.folder).toBe(false)
  })

  it('stays open when it cannot be dismissed, and still handles Escape', async () => {
    await openFolder({ dismissible: false })
    expect(find('[data-ui-dialog-close]')).toBeNull()
    const event = await press('Escape')
    expect(event.defaultPrevented).toBe(true)
    expect(wrapper.vm.folder).toBe(true)
  })

  it('closes one layer at a time: menu, confirmation, then first dialog', async () => {
    await openFolder()
    find('#menu')!.focus()
    find('#menu')!.click()
    await settle()
    await press('Escape')
    expect(find('[role="menu"]')).toBeNull()
    expect(wrapper.vm.folder).toBe(true)

    find('#menu')!.click()
    await settle()
    await press('Enter')
    find('[role="menuitem"]')!.click()
    await settle()
    expect(document.activeElement).toBe(find('#cancel'))
    expect(isInert('#name')).toBe(true)
    const [confirm, folder] = [find('#cancel')!, find('#name')!].map((element) => element.closest<HTMLElement>('.ui-dialog-layer')!)
    expect(confirm.style.zIndex).not.toBe(folder.style.zIndex)

    await press('Escape')
    expect(wrapper.vm.confirm).toBe(false)
    expect(wrapper.vm.folder).toBe(true)
    expect(isInert('#name')).toBe(false)
    expect(document.activeElement).toBe(find('#menu'))
  })

  it('falls back to the page when the button that opened it is gone', async () => {
    await openFolder()
    wrapper.vm.openerShown = false
    await settle()
    await press('Escape')
    expect(document.activeElement).toBe(find('main'))
  })

  it('frees the page if it is removed while open', async () => {
    await openFolder()
    wrapper.vm.confirm = true
    await settle()
    wrapper.vm.confirmMounted = false
    await settle()
    expect(isInert('#name')).toBe(false)
    expect(isInert('main')).toBe(true)
  })
})
