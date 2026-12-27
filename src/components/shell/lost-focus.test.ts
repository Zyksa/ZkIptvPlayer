// @vitest-environment happy-dom
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent } from 'vue'
import { useLostFocus } from './lost-focus'

let wrapper: VueWrapper
const get = (selector: string) => document.querySelector<HTMLElement>(selector)!
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

beforeEach(() => {
  document.body.innerHTML = '<main tabindex="-1"><button id="first">Un</button><button id="second">Deux</button></main>'
  wrapper = mount(defineComponent({ setup() { useLostFocus() }, template: '<i />' }))
})
afterEach(() => { wrapper.unmount() })

describe('useLostFocus', () => {
  it('goes to the screen when the focused button is removed', async () => {
    get('#first').focus()
    get('#first').remove()
    await settle()
    expect(document.activeElement).toBe(get('main'))
  })

  it('leaves the focus to whoever took it meanwhile', async () => {
    get('#first').focus()
    get('#first').remove()
    get('#second').focus()
    await settle()
    expect(document.activeElement).toBe(get('#second'))
  })

  it('does nothing after a click beside everything', async () => {
    get('#first').focus()
    get('#first').blur()
    await settle()
    get('#first').remove()
    await settle()
    expect(document.activeElement).toBe(document.body)
  })

  it('goes to the dialog above the screen', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" tabindex="-1"><button id="inside">Trois</button></div>')
    get('main').setAttribute('inert', '')
    get('#inside').focus()
    get('#inside').remove()
    await settle()
    expect(document.activeElement).toBe(get('[role="dialog"]'))
  })
})
