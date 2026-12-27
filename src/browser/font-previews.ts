import type { FontChoice, FontPreviews, LayoutChoice } from '../drafts'
import { getFontCatalog, imageBase64, typeface } from './fonts'
import { vision } from './runtime'
import type { Output, Prepared } from './types'

export async function previewFonts(prepared: Prepared, text: string, signal: AbortSignal,
  font?: FontChoice, layout?: LayoutChoice, texture?: boolean): Promise<FontPreviews> {
  const catalog = await getFontCatalog(text, signal)
  const matching = catalog.fonts.filter(({ id }) => prepared.candidates.includes(id) || id.startsWith('system-'))
  const faces = font ? catalog.fonts.filter(({ id }) => id === font.family) : matching
  const candidates = []
  for (const face of faces) {
    if (face.missing?.length) continue
    const weight = font?.weight ?? (face.id.startsWith('system-') && prepared.bold ? 700 : face.default_weight ?? 400)
    const options = { text, font: await typeface({ family: face.id, weight }, text), layout, texture }
    const rendered = await vision<Output>('render', { prepared, options }, signal)
    candidates.push({ id: face.id, label: face.label, style: face.style, weight, preview: await imageBase64(rendered.preview) })
  }
  return { ...catalog, candidates, match: 'approximate', original: await imageBase64(prepared.originalImage) }
}
