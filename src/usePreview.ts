import { useEffect, useState } from 'react'
import { editForm, renderKey, selectionKey, type Edit, type Form } from './drafts'
import { makeMask, type SourceImage } from './image'
import { typeface } from './browser/fonts'
import { vision } from './browser/runtime'
import type { Output, Prepared } from './browser/types'

export function message(error: unknown) {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return '存储空间不足，请先导出结果并清理旧草稿。'
  return error instanceof Error && error.name !== 'TypeError' ? error.message : '处理失败，请重试。'
}

type Scan = { key: string; prepared?: Prepared; error?: string }
type Render = { key: string; result?: Output; error?: string }

export function usePreview(source: SourceImage, form: Form, current: Edit | undefined, ready: boolean) {
  const [scan, setScan] = useState<Scan>()
  const [render, setRender] = useState<Render>()
  const [retry, setRetry] = useState(0)
  const [refresh, setRefresh] = useState<string>()
  const original = current && editForm(current)
  const key = selectionKey(form)
  const saved = original && selectionKey(original) === key && refresh !== current?.view.id ? current : undefined
  const input = renderKey(form)
  const applied = !!(saved && original && renderKey(original) === input)
  const selected = form.marks.length > 0
  const prepared = saved?.prepared ?? (scan?.key === key ? scan.prepared : undefined)
  const canRender = ready && prepared && !applied && (form.eraseOnly || !!form.text.trim())
  const result = canRender && render?.key === input ? render.result : undefined
  const error = !saved && scan?.key === key ? scan.error : undefined
  const renderError = canRender && render?.key === input ? render.error : undefined
  const font = form.font ?? { family: 'system-sans', weight: prepared?.bold ? 700 : 400 }

  // Selection and typography have separate lifetimes. Typing should never
  // invalidate a running OCR job. Ignore stale results from either stage.
  useEffect(() => {
    setScan(undefined)
    if (!selected || saved || !ready) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const mask = await makeMask(source, form.marks)
        const prepared = await vision<Prepared>('prepare', { image: source.blob, ...mask, orientation: form.orientation, manual: form.manual }, signal)
        if (!signal.aborted) setScan({ key, prepared })
      } catch (cause) {
        if (!signal.aborted) setScan({ key, error: message(cause) })
      }
    }, 220)
    return () => { clearTimeout(timer); controller.abort() }
  }, [key, source, ready, saved, retry])

  useEffect(() => {
    setRender(undefined)
    if (!canRender || !prepared) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const text = form.eraseOnly ? '' : form.text.trim()
        const face = await typeface(form.eraseOnly ? undefined : font, text)
        const options = { text, font: face, layout: form.layout, texture: form.texture }
        const result = await vision<Output>('render', { prepared, options }, signal)
        if (!signal.aborted) setRender({ key: input, result })
      } catch (cause) {
        if (!signal.aborted) setRender({ key: input, error: message(cause) })
      }
    }, 140)
    return () => { clearTimeout(timer); controller.abort() }
  }, [input, prepared, canRender, retry])

  function rerun() {
    setRefresh(current?.view.id)
    setRetry((attempt) => attempt + 1)
  }
  function reset() {
    setRefresh(undefined)
  }
  const scanning = selected && ready && !prepared && !error
  return {
    prepared, result, applied, error: error ?? renderError, rerun, reset, font, scanning,
    rendering: !!canRender && !result && !renderError,
  }
}
