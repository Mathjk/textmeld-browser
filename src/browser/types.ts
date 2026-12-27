import type { LayoutChoice, TextOrientation } from '../drafts'

export const inkRevision = 3

export type Box = { x: number; y: number; width: number; height: number }
export type Letter = { text: string; position: number; left: number; right: number }
export type GlyphSlot = { left: number; right: number }
export type Prepared = {
  crop: Box
  originalImage: Blob
  background: Blob
  erase: Uint8Array
  matrix: number[]
  plane: { width: number; height: number }
  ink: Box
  color: number[]
  original: string
  letters: Letter[]
  glyphSlots?: GlyphSlot[]
  inkRevision?: number
  orientation: TextOrientation
  candidates: string[]
  softness: number
  bold?: boolean
}
export type Typeface = { key: string; weight: number; binary?: ArrayBuffer; serif?: boolean; variable?: boolean }
export type RenderOptions = { text: string; font: Typeface; layout?: LayoutChoice; texture?: boolean }
export type Output = { patch: Blob; preview: Blob; softened: boolean }

export type WorkerActions = {
  detect: { image: Blob }
  prepare: { image: Blob; mask: Blob; crop: Box; orientation: TextOrientation; manual?: boolean }
  render: { prepared: Prepared; options: RenderOptions }
  sample: { options: RenderOptions }
}
