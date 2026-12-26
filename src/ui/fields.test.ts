// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import UiButton from './UiButton.vue'
import UiCheckbox from './UiCheckbox.vue'
import UiField from './UiField.vue'
import UiPasswordField from './UiPasswordField.vue'
import UiSelect from './UiSelect.vue'
import UiSwitch from './UiSwitch.vue'

describe('UiField', () => {
  it('links the label, the help and the error to the control', async () => {
    const wrapper = mount(UiField, { props: { label: 'Adresse du serveur', help: 'Exemple : http://exemple.fr:8080' } })
    const input = wrapper.get('input')
    expect(wrapper.get('label').attributes('for')).toBe(input.attributes('id'))
    expect(input.attributes('aria-invalid')).toBeUndefined()

    await wrapper.setProps({ error: "Cette adresse n'est pas valide." })
    expect(input.attributes('aria-invalid')).toBe('true')
    const described = input.attributes('aria-describedby')!.split(' ').map((id) => wrapper.get(`[id="${id}"]`).text())
    expect(described).toEqual(["Cette adresse n'est pas valide.", 'Exemple : http://exemple.fr:8080'])
  })

  it('passes attributes to the control and the class to the outside', () => {
    const wrapper = mount(UiField, {
      props: { label: 'Identifiant' },
      attrs: { class: 'mt-4', name: 'username', autocomplete: 'username' },
    })
    expect(wrapper.classes()).toContain('mt-4')
    expect(wrapper.get('input').attributes()).toMatchObject({ name: 'username', autocomplete: 'username' })
    expect(wrapper.get('input').classes()).not.toContain('mt-4')
  })

  it('clears the text and keeps the focus in the field', async () => {
    const wrapper = mount(UiField, {
      attachTo: document.body,
      props: { label: 'Rechercher', type: 'search', clearable: true, modelValue: 'dune' },
    })
    await wrapper.get('button[aria-label="Effacer"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['']])
    expect(wrapper.emitted('clear')).toHaveLength(1)
    expect(document.activeElement).toBe(wrapper.get('input').element)
    wrapper.unmount()
  })
})

it('UiPasswordField shows and hides the password', async () => {
  const wrapper = mount(UiPasswordField, { props: { modelValue: 'l1I0O' }, attrs: { name: 'password' } })
  expect(wrapper.get('input').attributes()).toMatchObject({ type: 'password', autocomplete: 'current-password', name: 'password' })
  await wrapper.get('button').trigger('click')
  expect(wrapper.get('input').attributes('type')).toBe('text')
  expect(wrapper.get('button').attributes('aria-label')).toBe('Masquer le mot de passe')
})

it('UiSelect keeps the type of its values', async () => {
  const wrapper = mount(UiSelect<number>, {
    props: { label: "Pas d'avance", modelValue: 10, options: [10, 15, 30].map((value) => ({ value, label: `${value} s` })) },
  })
  await wrapper.get('select').setValue('30')
  expect(wrapper.emitted('update:modelValue')).toEqual([[30]])
})

it('UiCheckbox and UiSwitch are named by their label, not by their help', async () => {
  for (const component of [UiCheckbox, UiSwitch]) {
    const wrapper = mount(component, { props: { label: 'Rester connecté', help: 'En clair.' } })
    const input = wrapper.get('input')
    expect(wrapper.get(`[id="${input.attributes('aria-labelledby')}"]`).text()).toBe('Rester connecté')
    expect(wrapper.get(`[id="${input.attributes('aria-describedby')}"]`).text()).toBe('En clair.')
    await input.setValue(true)
    expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
  }
})

it('UiButton ignores clicks and form submission while loading, without losing the focus', async () => {
  const onClick = vi.fn()
  const wrapper = mount(UiButton, {
    attachTo: document.body, props: { loading: true, type: 'submit' }, attrs: { onClick }, slots: { default: 'Connexion…' },
  })
  const button = wrapper.get('button').element
  button.focus()
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })
  button.dispatchEvent(event)
  expect(onClick).not.toHaveBeenCalled()
  expect(event.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(button)
  expect(button.getAttribute('aria-busy')).toBe('true')

  await wrapper.setProps({ loading: false })
  button.click()
  expect(onClick).toHaveBeenCalledTimes(1)
  wrapper.unmount()
})
