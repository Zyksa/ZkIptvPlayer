// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import UiTabs from './UiTabs.vue'

const tabs = [
  { id: 'all', label: 'Tout' },
  { id: 'live', label: 'Chaînes', count: 3200 },
  { id: 'movie', label: 'Films', disabled: true },
  { id: 'series', label: 'Séries', count: 0 },
]

function mountTabs(modelValue = 'all') {
  const wrapper = mount(UiTabs, {
    attachTo: document.body,
    props: {
      label: 'Type de contenu', tabs, modelValue,
      'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }),
    },
    slots: { default: ({ active }: { active: string }) => `Résultats : ${active}` },
  })
  return wrapper
}

let wrapper: ReturnType<typeof mountTabs>
const tab = (name: string) => wrapper.findAll('[role="tab"]').find((item) => item.text().startsWith(name))!
const press = async (key: string) => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await nextTick()
}
afterEach(() => wrapper.unmount())

describe('UiTabs', () => {
  it('links the selected tab and its panel', () => {
    wrapper = mountTabs()
    const panel = wrapper.get('[role="tabpanel"]')
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('Type de contenu')
    expect(tab('Tout').attributes('aria-controls')).toBe(panel.attributes('id'))
    expect(panel.attributes('aria-labelledby')).toBe(tab('Tout').attributes('id'))
    expect(panel.text()).toBe('Résultats : all')
  })

  it('is a single stop for the Tab key', () => {
    wrapper = mountTabs('live')
    expect(wrapper.findAll('[role="tab"]').map((item) => item.attributes('tabindex'))).toEqual(['-1', '0', '-1', '-1'])
  })

  it('stays reachable when the selected tab no longer exists', () => {
    wrapper = mountTabs('season-9')
    expect(tab('Tout').attributes('tabindex')).toBe('0')
  })

  it('selects with the arrows, Home and End, skipping a disabled tab', async () => {
    wrapper = mountTabs('live')
    ;(tab('Chaînes').element as HTMLElement).focus()
    await press('ArrowRight')
    expect(wrapper.props('modelValue')).toBe('series')
    expect(document.activeElement).toBe(tab('Séries').element)
    await press('ArrowRight')
    expect(wrapper.props('modelValue')).toBe('all')
    await press('ArrowLeft')
    expect(wrapper.props('modelValue')).toBe('series')
    await press('Home')
    expect(wrapper.props('modelValue')).toBe('all')
    await press('End')
    expect(wrapper.props('modelValue')).toBe('series')
  })

  it('writes counts the French way, and shows a real zero but not an unknown number', () => {
    wrapper = mountTabs()
    expect(tab('Chaînes').text().replace(/\s/g, ' ')).toBe('Chaînes 3 200')
    expect(tab('Séries').text()).toMatch(/0$/)
    expect(tab('Tout').text()).toBe('Tout')
  })
})
