import { useState } from 'react'
import { useUrl } from './components'
import FontMatching from './FontMatching'
import Icon from './Icon'
import { selectionKey, type Form, type LayoutChoice, type TextOrientation } from './drafts'
import { limits } from './image'
import { usesOriginalPositions } from './browser/spacing'
import type { usePreview } from './usePreview'

type Props = {
  form: Form
  update: (changes: Partial<Form>) => void
  preview: ReturnType<typeof usePreview>
  ready: boolean
  disabled: boolean
  apply: () => void
  next: () => void
  error: string
}

function Adjustment({ label, min, max, value, unit = 'px', change }: {
  label: string; min: number; max: number; value: number; unit?: string; change: (value: number) => void
}) {
  return <label className="adjustment">{label}
    <input type="range" min={min} max={max} value={value} aria-label={label} onChange={(event) => change(event.currentTarget.valueAsNumber)} />
    <span>{value} {unit}</span>
  </label>
}

function Detail({ original, preview }: { original: Blob; preview: Blob }) {
  const [showBefore, setBefore] = useState(false)
  const url = useUrl(showBefore ? original : preview)
  return <button type="button" className="detail-compare" aria-label="局部预览，点击切换原图" aria-pressed={showBefore}
    onClick={() => setBefore(!showBefore)}>
    <img src={url} alt={showBefore ? '原图局部' : '替换预览'} />
    <span><Icon name="compare" />{showBefore ? '原图 · 点击查看预览' : '预览 · 点击查看原图'}</span>
  </button>
}

export default function Inspector({ form, update, preview, ready, disabled, apply, next, error }: Props) {
  const { prepared, applied, result, font, scanning, rendering } = preview
  const { orientation, layout, text, eraseOnly, manual } = form
  const [composing, setComposing] = useState(false)
  const count = Array.from(text).length
  const selected = form.marks.length > 0
  const setLayout = (value: Partial<LayoutChoice>) => update({ layout: { spacing: 0, ...layout, ...value } })
  const original = prepared?.original
  const keepSlots = orientation === 'vertical' || usesOriginalPositions(original ?? '', text.trim())
  const color = '#' + (prepared?.color ?? [30, 30, 30]).map((n) => n.toString(16).padStart(2, '0')).join('')
  const system = font.family.startsWith('system-')
  const status = !selected ? '框选或涂抹一处文字' : !ready ? '先下载上方的识别资源' : scanning ? '正在分析选区…' :
    preview.error ? '无法生成预览' : applied ? '改动已应用' : rendering ? '正在绘制…' : result ? '正在预览，应用后可导出' :
    eraseOnly ? '' : '输入新文字即可预览'
  function type(value: string) {
    update({ text: Array.from(value.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ')).slice(0, limits.max_text).join('') })
  }

  return <section className="panel inspector" aria-label="文字编辑">
    <div className="panel-header"><h2><Icon name="type" />文字编辑</h2>
      {form.selected && <button type="button" className="tool-button link" onClick={next} disabled={disabled}><Icon name="plus" />新增一处</button>}
    </div>
    <fieldset className="inspector-fields" disabled={disabled}>
      <div className="segmented" role="group" aria-label="处理方式">
        <button type="button" aria-pressed={!eraseOnly} onClick={() => update({ eraseOnly: false })}><Icon name="edit" />替换文字</button>
        <button type="button" aria-pressed={!!eraseOnly} onClick={() => update({ eraseOnly: true })}><Icon name="eraser" />仅擦除</button>
      </div>
      <div className="row">
        <label htmlFor="orientation">文字方向</label>
        <select id="orientation" value={orientation} onChange={(event) => update({ orientation: event.currentTarget.value as TextOrientation })}>
          <option value="horizontal">横排</option>
          <option value="vertical">竖排（字直立）</option>
          <option value="clockwise">顺时针 90°</option>
          <option value="counterclockwise">逆时针 90°</option>
        </select>
      </div>
      <div className="recognition">
        <div className="row">
          <label className="check"><input type="checkbox" checked={!!manual} onChange={(event) => update({ manual: event.currentTarget.checked })} />手动修补</label>
          {selected && ready && <button type="button" className="text-button" disabled={scanning} onClick={preview.rerun}>
            <Icon name="refresh" />{manual ? '重新修补' : '重新识别'}</button>}
        </div>
        {manual ? <p>将填补选区内的全部内容，请避开相邻图案。</p> :
          original ? <div className="recognized">
            <span>原文</span><strong>{original}</strong>
            {!eraseOnly && <button type="button" className="text-button" onClick={() => type(original)}>填入</button>}
          </div> : <p>{scanning ? '正在识别文字与取色…' : '自动识别原文和颜色，漏识别时可手动修补。'}</p>}
      </div>
      {preview.error && <p className="error" role="alert">{preview.error}</p>}
      {!eraseOnly && <>
        <div className="text-field">
          <div className="row"><label htmlFor="replacement">新文字</label><small>{count} / {limits.max_text}</small></div>
          <textarea id="replacement" rows={2} placeholder="输入替换后的文字" value={text}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={(event) => { setComposing(false); type(event.currentTarget.value) }}
            onChange={(event) => composing ? update({ text: event.currentTarget.value }) : type(event.currentTarget.value)} />
        </div>
        <div className="quick-font">
          <select aria-label="选择字体" value={form.font?.family ?? 'auto'} onChange={(event) => {
            const family = event.currentTarget.value
            update({ font: family === 'auto' ? undefined : { family, weight: font.weight === 700 ? 700 : 400 } })
          }}>
            <option value="auto">自动匹配字重</option>
            <option value="system-sans">系统黑体</option>
            <option value="system-serif">系统宋体</option>
            {!system && <option value={font.family}>已选字库字体</option>}
          </select>
          {system && <button type="button" aria-label="加粗" aria-pressed={font.weight === 700} className="bold-button"
            onClick={() => update({ font: { ...font, weight: font.weight === 700 ? 400 : 700 } })}>B</button>}
          <input type="color" aria-label="文字颜色" title="文字颜色" value={layout?.color ?? color}
            onChange={(event) => setLayout({ color: event.currentTarget.value })} />
          <button type="button" className="text-button" disabled={!layout?.color} title="恢复自动取色" onClick={() => setLayout({ color: undefined })}>原色</button>
        </div>
        <details className="tuning">
          <summary>大小与位置<small>{layout?.scale ?? 100}%</small></summary>
          <div className="adjustments">
            <Adjustment label="字号缩放" min={50} max={150} value={layout?.scale ?? 100} unit="%" change={(scale) => setLayout({ scale })} />
            <Adjustment label="水平偏移" min={-24} max={24} value={layout?.x ?? 0} change={(x) => setLayout({ x })} />
            <Adjustment label="垂直偏移" min={-24} max={24} value={layout?.y ?? 0} change={(y) => setLayout({ y })} />
            {keepSlots && <label className="check"><input type="checkbox" checked={layout?.mode !== 'natural'}
              onChange={(event) => setLayout({ mode: event.currentTarget.checked ? undefined : 'natural', spacing: 0 })} />按原图字位排版</label>}
            {keepSlots && layout?.mode !== 'natural' ?
              <Adjustment label="字距微调" min={-8} max={8} value={layout?.spacing ?? 0} change={(spacing) => setLayout({ spacing })} /> :
              orientation !== 'vertical' && <label className="row">短行对齐<select value={layout?.align ?? 'left'}
                onChange={(event) => setLayout({ align: event.currentTarget.value as LayoutChoice['align'] })}>
                <option value="left">靠左</option><option value="center">居中</option><option value="right">靠右</option>
              </select></label>}
            <div className="row">
              <label className="check"><input type="checkbox" checked={!!form.texture} onChange={(event) => update({ texture: event.currentTarget.checked })} />匹配字边柔和度</label>
              <button type="button" className="text-button" onClick={() => update({ layout: undefined, texture: false })}>重置微调</button>
            </div>
            {form.texture && result && <p>{result.softened ? '已匹配原字的柔和边缘。' : '原字边缘清晰，本次保留锐度。'}</p>}
          </div>
        </details>
        <FontMatching key={selectionKey(form)} prepared={prepared} text={text || original || ''} chosen={form.font}
          layout={layout} texture={form.texture} disabled={!ready || disabled} onChange={(font) => update({ font })} />
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      {prepared && result && <Detail original={prepared.originalImage} preview={result.preview} />}
      <div className="apply-area">
        <button type="button" className="button button-primary submit" disabled={composing || (!applied && !result)} onClick={applied ? next : apply}>
          {applied ? '继续改下一处' : '应用这一处'}<Icon name={applied ? 'arrow' : 'check'} />
        </button>
        <p role="status">{status}</p>
      </div>
    </fieldset>
  </section>
}
