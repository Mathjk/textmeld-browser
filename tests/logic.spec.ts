import { expect, test } from '@playwright/test'
import { foregroundColor, rebuildSmoothBackground } from '../src/browser/ink'
import { measuredSlots, protectBoundaryPunctuation, usesOriginalPositions } from '../src/browser/spacing'
import { selectionBounds } from '../src/image'
import { renderKey, selectionKey, type Form } from '../src/drafts'

test('mask rounding includes the brush radius and handles reversed corners at the image edge', () => {
  const image = { width: 150, height: 100 }
  expect(selectionBounds([{ kind: 'rectangle', start: { x: 140.1, y: 100 }, end: { x: 10.9, y: 30.1 } }], image))
    .toEqual({ x: 10, y: 30, width: 131, height: 70 })
  expect(selectionBounds([{ kind: 'brush', diameter: 11, points: [{ x: 3, y: 9 }, { x: 149, y: 75 }] }], image))
    .toEqual({ x: 0, y: 3, width: 150, height: 78 })
})

test('single-line Han layout uses measured centres and leaves unselected punctuation untouched', () => {
  expect(usesOriginalPositions('「山海」', '春日')).toBe(true)
  expect(usesOriginalPositions('山海', 'AB')).toBe(false)
  expect(usesOriginalPositions('山海', '春日好')).toBe(false)
  const width = 28, height = 10
  const letters = ['山', '海', '。'].map((text, i) => ({ text, position: 4 + i * 10, left: i * 10, right: i * 10 + 8 }))
  const mask = new Uint8Array(width * height)
  const selection = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) {
    const x = i % width
    mask[i] = x < 8 || (x >= 12 && x < 20) || x >= 25 ? 255 : 0
    selection[i] = x < 21 ? 255 : 0
  }
  const erase = mask.slice()
  expect(protectBoundaryPunctuation(letters, mask, erase, selection, width, height, 10)).toBe(true)
  expect(erase[26]).toBe(0)
  expect(erase[15]).toBe(255)
  expect(measuredSlots(letters, mask, width, height, 10)).toEqual([{ left: 0, right: 8 }, { left: 12, right: 20 }])
})

test('recover saturated stroke color and a linear gradient without modifying surrounding pixels', () => {
  const rgba = Uint8Array.from([179, 84, 46, 255, 180, 83, 47, 255, 245, 238, 198, 255, 200, 150, 101, 255])
  expect(foregroundColor(rgba, new Uint8Array([1, 1, 1, 1]), new Float32Array([220, 218, 14, 120]))).toEqual([179, 84, 46])
  const original = new Uint8Array(16 * 16 * 4)
  const erase = new Uint8Array(256)
  for (let n = 0; n < 256; n++) {
    const x = n % 16, y = Math.floor(n / 16)
    original.set([170 + x, 120 + y, 70, 255], 4 * n)
    if (x > 4 && x < 9 && y > 2 && y < 13) erase[n] = 255
  }
  const marked = original.slice()
  erase.forEach((mask, n) => { if (mask) marked.set([0, 0, 0, 255], 4 * n) })
  const restored = rebuildSmoothBackground(marked, erase, new Uint8Array(256).fill(255), 16, 16)
  expect(restored && Array.from(restored)).toEqual(Array.from(original))
})

test('typography invalidates a preview but never its OCR selection', () => {
  const base: Form = { marks: [], text: '山海', orientation: 'horizontal' }
  const changed: Form = { ...base, layout: { spacing: 2, color: '#654321' }, text: '春日' }
  expect(selectionKey(base)).toBe(selectionKey(changed))
  expect(renderKey(base)).not.toBe(renderKey(changed))
  expect(selectionKey(base)).not.toBe(selectionKey({ ...base, manual: true }))
  expect(renderKey({ ...base, eraseOnly: true })).toBe(renderKey({ ...changed, eraseOnly: true }))
})
