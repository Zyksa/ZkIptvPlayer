import type { Component } from 'vue'

export interface SelectOption<T extends string | number = string> {
  value: T
  label: string
  disabled?: boolean
}

export interface TabItem {
  id: string
  label: string
  /** Left out until the real number is known: a zero would say "empty". */
  count?: number
  disabled?: boolean
}

export interface MenuItem {
  id: string
  label: string
  /** Second line, smaller: "Dernière actualisation le 26 déc., 18:40". */
  hint?: string
  icon?: Component
  danger?: boolean
  disabled?: boolean
  /** With `checked`, shows a check mark. Radio: one choice within its group. */
  kind?: 'checkbox' | 'radio'
  checked?: boolean
  /** Neighbours with the same group are gathered under this title. */
  group?: string
  /** Draws a line above, for an action to keep apart such as signing out. */
  separated?: boolean
}
