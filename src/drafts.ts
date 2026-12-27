import type { Mark } from './image'
import type { Prepared } from './browser/types'

export type FontChoice = { family: string; weight: number }
export type LayoutChoice = {
  spacing: number
  mode?: 'natural'
  color?: string
  scale?: number
  x?: number
  y?: number
  align?: 'left' | 'center' | 'right'
}
export type TextOrientation = 'horizontal' | 'vertical' | 'clockwise' | 'counterclockwise'
export type Form = {
  selected?: string
  text: string
  marks: Mark[]
  orientation: TextOrientation
  layout?: LayoutChoice
  font?: FontChoice
  texture?: boolean
  eraseOnly?: boolean
  manual?: boolean
}
export type Edit = {
  // Keep the original IndexedDB record format for projects created in 1.4.
  view: Omit<Form, 'selected' | 'font' | 'layout'> & {
    id: string
    original: string
    font?: FontChoice | null
    layout?: LayoutChoice | null
    providers?: { render: string }
  }
  prepared: Prepared
  patch: Blob
}
export type FontFace = {
  id: string; label: string; style: string; weights: number[]; aliases?: string[]; missing?: string[]
  source: 'bundled' | 'upload' | 'download'; default_weight: number | null
}
export type FontCandidate = { id: string; label: string; style: string; weight: number; preview: string }
export type OnlineFont = {
  id: string; label: string; style: string; aliases: string[]; installed: boolean; source_url: string; size_bytes: number
}
export type FontScript = 'all' | 'zh' | 'zh-Hans' | 'zh-Hant' | 'latin' | 'japanese' | 'korean'
export type OnlineFontPage = { items: OnlineFont[]; total: number; page: number; page_size: number }
export type FontCatalog = { fonts: FontFace[]; online: OnlineFont[]; online_total?: number; max_font_bytes: number }
export type FontPreviews = FontCatalog & { original: string; match: 'approximate'; candidates: FontCandidate[] }
export type AddedFont = FontCatalog & { added_id: string }

const preferenceKey = 'textmeld.providers.v1'
export function defaultFont() {
  try {
    const stored = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null')
    return stored?.render === 'pillow-serif' ? 'system-serif' : 'auto'
  } catch { return 'auto' }
}

export function rememberFont(serif: boolean) {
  localStorage.setItem(preferenceKey, JSON.stringify({ ocr: 'local', inpaint: 'local', render: serif ? 'pillow-serif' : 'pillow' }))
}

export function initialForm(): Form {
  const font = defaultFont() === 'system-serif' ? { family: 'system-serif', weight: 400 } : undefined
  return { text: '', marks: [], orientation: 'horizontal', font }
}

export function editForm({ view }: Edit): Form {
  return {
    selected: view.id, text: view.text, marks: view.marks, orientation: view.orientation ?? 'horizontal',
    font: view.font ?? (view.providers?.render === 'pillow-serif' ? { family: 'system-serif', weight: 400 } : undefined),
    layout: view.layout ?? undefined, texture: view.texture, eraseOnly: view.eraseOnly, manual: view.manual,
  }
}

export function selectionKey(form: Form) {
  return JSON.stringify([form.marks, form.orientation, !!form.manual])
}

export function renderKey(form: Form) {
  const layout = form.layout
  const style = form.eraseOnly ? null : [
    form.text.trim(), form.font?.family, form.font?.weight, !!form.texture,
    layout?.spacing ?? 0, layout?.mode, layout?.color, layout?.scale ?? 100,
    layout?.x ?? 0, layout?.y ?? 0, layout?.align ?? 'left',
  ]
  return JSON.stringify([selectionKey(form), style])
}
