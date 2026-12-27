import { useEffect, useRef, useState } from 'react'
import { apply, commit, saveSession, type Project } from './browser/draft-store'
import { vision } from './browser/runtime'
import type { Box } from './browser/types'
import { editForm, initialForm, type Edit, type Form } from './drafts'
import type { Mark, Tool } from './image'
import { usePreview, message } from './usePreview'
import { ExportDialog } from './components'
import ImageStage from './ImageStage'
import Inspector from './Inspector'
import Icon from './Icon'

type Props = {
  project: Project
  initial: Form
  ready: boolean
  disabled: boolean
  dialog?: string
  setSaving: (busy: boolean) => void
  setProject: (project: Project) => void
  chooseFile: () => void
  closeDialog: () => void
}

type Snapshot = { form: Form; edits: Edit[] }
const zoomLevels = [1, 1.25, 1.5, 2, 3, 4, 6, 8]
const tools = [
  { id: 'rectangle', label: '框选', key: 'R', icon: 'rectangle' },
  { id: 'brush', label: '画笔', key: 'B', icon: 'brush' },
  { id: 'pan', label: '移动', key: 'H', icon: 'hand' },
] as const
const toolFor = (form: Form) => form.marks[0]?.kind ?? 'rectangle'

export default function Editor({ project, initial, ready, disabled, setSaving, setProject, chooseFile, dialog, closeDialog }: Props) {
  const { source, edits } = project
  const [form, setForm] = useState(initial)
  const [past, setPast] = useState<Snapshot[]>([])
  const [future, setFuture] = useState<Snapshot[]>([])
  const [zoom, setZoom] = useState(0)
  const [tool, setTool] = useState<Tool>(toolFor(initial))
  const [brushSize, setBrushSize] = useState(Math.max(1, Math.min(100, Math.round(Math.min(source.width, source.height) / 18))))
  const [compare, setCompare] = useState(false)
  const [lines, setLines] = useState<Box[]>([])
  const [detecting, setDetecting] = useState(false)
  const [error, setError] = useState('')
  const [saveWarning, setSaveWarning] = useState('')
  const [notice, setNotice] = useState('')
  const panel = useRef<HTMLElement>(null)
  const writing = useRef(false)
  const current = edits.find(({ view }) => view.id === form.selected)
  const preview = usePreview(source, form, current, ready)
  const { applied, prepared, result } = preview
  const layers: Pick<Edit, 'patch' | 'prepared'>[] = edits.filter((edit) => !result || edit !== current)
  if (prepared && result) layers.push({ patch: result.patch, prepared })
  const canCompare = layers.length > 0
  const comparing = compare && canCompare
  const locked = disabled || detecting
  const selected = !!form.marks.length

  useEffect(() => {
    let active = true
    void saveSession(project, form).then(() => { if (active) setSaveWarning('') })
      .catch((cause) => { if (active) setSaveWarning('自动保存失败。' + message(cause)) })
    return () => { active = false }
  }, [project, form])

  function update(changes: Partial<Form>) {
    setForm((previous) => ({ ...previous, ...changes }))
    setNotice('')
    setError('')
  }

  function select(next: Form) {
    setCompare(false)
    setLines([])
    setError('')
    setNotice('')
    preview.reset()
    setForm(next)
    setTool(toolFor(next))
  }

  function changeSelection(marks: Mark[], startNew = false) {
    setPast([...past.slice(-39), { form, edits }])
    setFuture([])
    setLines([])
    setCompare(false)
    if (startNew) {
      preview.reset()
      setNotice('')
      setError('')
      setForm({ ...initialForm(), manual: form.manual, eraseOnly: form.eraseOnly, marks })
    } else update({ marks })
  }

  function mark(next: Mark, resize = false) {
    const newArea = applied && !resize
    const brush = !newArea && next.kind === 'brush' && form.marks[0]?.kind === 'brush'
    if (brush && form.marks.length >= 64) {
      setError('同一选区最多支持 64 笔，请先应用或清空。')
      return
    }
    const marks = brush ? [...form.marks, next] : [next]
    changeSelection(marks, newArea)
    if (lines.length) setTool('rectangle')
  }

  async function save(work: () => Promise<void>) {
    if (locked || writing.current) return
    writing.current = true
    setSaving(true)
    setError('')
    try { await work() }
    catch (cause) { setError(message(cause)) }
    finally { writing.current = false; setSaving(false) }
  }

  function applyPreview() {
    if (!result || !prepared || applied) return
    void save(async () => {
      const id = form.selected ?? crypto.randomUUID()
      const { selected: _selected, ...fields } = form
      const edit: Edit = {
        view: { ...fields, text: form.eraseOnly ? '' : form.text.trim(), font: form.font ?? preview.font, id, original: prepared.original },
        prepared, patch: result.patch,
      }
      const updated = await apply(project, edit)
      setPast([...past.slice(-39), { edits, form: current ? editForm(current) : initialForm() }])
      setFuture([])
      setProject(updated)
      select(editForm(edit))
      setNotice('已应用。可调整四角，或直接框选下一处。')
      if (window.matchMedia('(max-width: 800px)').matches) panel.current?.scrollIntoView({ block: 'start' })
    })
  }

  function deleteEdit(edit: Edit) {
    void save(async () => {
      const next = edit === current ? initialForm() : form
      const updated = await commit(project, edits.filter((entry) => entry !== edit), next.selected)
      setPast([...past.slice(-39), { edits, form }])
      setFuture([])
      setProject(updated)
      select(next)
      setNotice('已删除改动，可撤销。')
    })
  }

  function history(redo: boolean) {
    const from = redo ? future : past
    const destination = from.at(-1)
    if (!destination) return
    void save(async () => {
      if (destination.edits !== edits) setProject(await commit(project, destination.edits, destination.form.selected))
      const snapshot = { edits, form }
      if (redo) { setPast([...past, snapshot]); setFuture(future.slice(0, -1)) }
      else { setFuture([...future, snapshot]); setPast(past.slice(0, -1)) }
      select(destination.form)
      setNotice(redo ? '已重做' : '已撤销')
    })
  }

  async function findLines() {
    if (lines.length) { setLines([]); return }
    if (locked || !ready) return
    setCompare(false)
    setError('')
    setDetecting(true)
    try {
      const boxes = await vision<Box[]>('detect', { image: source.blob })
      setLines(boxes)
      setNotice(boxes.length ? '' : '没有找到文字，请手动框选。')
    } catch (cause) { setError(message(cause)) }
    finally { setDetecting(false) }
  }

  function next() {
    select(initialForm())
    if (window.matchMedia('(max-width: 800px)').matches) panel.current?.scrollIntoView({ block: 'start' })
  }
  function useTool(value: Tool) {
    setCompare(false)
    setLines([])
    setTool(value)
  }
  function changeZoom(delta: number) {
    setZoom((value) => Math.max(0, Math.min(zoomLevels.length - 1, value + delta)))
  }
  function toggleCompare() {
    if (!canCompare) return
    setLines([])
    setCompare(!comparing)
  }

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (dialog || event.isComposing || locked || event.defaultPrevented) return
      const command = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (command && key === 'enter') { event.preventDefault(); applyPreview(); return }
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      if (command && (key === 'z' || key === 'y')) {
        event.preventDefault()
        history(event.shiftKey || key === 'y')
        return
      }
      if (command || event.altKey) return
      if (key === 'escape') {
        if (compare || lines.length) { setCompare(false); setLines([]) }
        else if (selected) changeSelection([])
      }
      if (key === 'c') toggleCompare()
      if (key === '+' || key === '=') changeZoom(1)
      if (key === '-') changeZoom(-1)
      if (key === '0') setZoom(0)
      for (const item of tools) if (item.key.toLowerCase() === key) useTool(item.id)
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  })

  return <>
    {(project.temporary || saveWarning) && <p className="error notice" role="alert">
      {project.temporary ? '无法写入本地草稿，当前图片只保留到离开页面。请及时导出。' : saveWarning}
    </p>}
    <div className="work-grid">
      <div className="canvas-column">
        <section className="panel editor" aria-label="图片与选区" ref={panel}>
          <div className="toolbar">
            <div className="tool-group" role="group" aria-label="选区工具">
              {tools.map((item) => <button key={item.id} type="button" className="tool-button" disabled={locked}
                title={item.label + ' (' + item.key + ')'} aria-pressed={!comparing && !lines.length && tool === item.id} onClick={() => useTool(item.id)}>
                <Icon name={item.icon} />{item.label}
              </button>)}
              <button className="tool-button" type="button" aria-pressed={!!lines.length} onClick={() => void findLines()} disabled={locked || !ready}>
                <Icon name="scan" />{detecting ? '查找中…' : lines.length ? '结束查找' : '整图找字'}
              </button>
            </div>
            <div className="tool-group" role="group" aria-label="编辑操作">
              <button type="button" className="tool-button" aria-label="撤销" title="撤销 (Ctrl Z)" disabled={locked || !past.length} onClick={() => history(false)}><Icon name="undo" /></button>
              <button type="button" className="tool-button" aria-label="重做" title="重做 (Ctrl Shift Z)" disabled={locked || !future.length} onClick={() => history(true)}><Icon name="redo" /></button>
              <button type="button" className="tool-button" aria-label="清空选区" title="清空选区 (Esc)" disabled={locked || !selected} onClick={() => changeSelection([])}><Icon name="trash" /></button>
            </div>
            <button type="button" className="tool-button view-button" aria-pressed={comparing} disabled={!canCompare || locked} title="对比 (C)" onClick={toggleCompare}>
              <Icon name="compare" />{comparing ? '返回编辑' : '对比'}
            </button>
          </div>
          <div className="stage">
            <ImageStage image={source} layers={layers} compare={comparing} zoom={zoomLevels[zoom]} tool={tool} brushSize={brushSize}
              marks={form.marks} editable={!locked} onMark={mark} preview={!!result || applied} lines={lines} />
            {!comparing && (lines.length > 0 || !!result || preview.scanning || detecting) && <span className="stage-tag">
              {lines.length ? '找到 ' + lines.length + ' 个区域，点击选择' : detecting ? '正在查找文字…' : preview.scanning ? '正在分析选区…' : '预览中'}
            </span>}
          </div>
          <div className="editor-footer">
            <button type="button" className="tool-button" disabled={locked} onClick={chooseFile}><Icon name="upload" />换图</button>
            <div className="image-meta"><span title={source.name}>{source.name}</span><small>{source.width} × {source.height}</small></div>
            {tool === 'brush' && !comparing && <label className="brush-control">画笔<input type="range" aria-label="画笔大小" min="1" max="200" value={brushSize}
              onChange={(event) => setBrushSize(event.currentTarget.valueAsNumber)} />{brushSize}px</label>}
            <div className="zoom-control" role="group" aria-label="图片缩放">
              <button className="tool-button" type="button" aria-label="缩小" disabled={!zoom} onClick={() => changeZoom(-1)}><Icon name="minus" /></button>
              <button className="tool-button zoom-value" type="button" aria-label="适应窗口" onClick={() => setZoom(0)}>{zoom ? zoomLevels[zoom] * 100 + '%' : '适应'}</button>
              <button className="tool-button" type="button" aria-label="放大" disabled={zoom === zoomLevels.length - 1} onClick={() => changeZoom(1)}><Icon name="plus" /></button>
            </div>
          </div>
        </section>
        <div className="canvas-info" role="status">
          <span>{notice || (tool === 'pan' ? '按住拖动画布，使用 + 和 − 缩放。' : tool === 'brush' ? '可分多笔涂抹，覆盖同一处文字。' :
            selected ? '拖动选框四角调整范围。' : '拖动框选一行文字，或点击「整图找字」。')}</span>
          {source.originalSize && <span>原图 {source.originalSize}，已等比缩小</span>}
        </div>
      </div>
      <aside className="details">
        <Inspector form={form} update={update} preview={preview} ready={ready} disabled={locked} apply={applyPreview} next={next} error={error} />
        <section className="panel edits">
          <div className="panel-header"><h2><Icon name="layers" />已应用的改动</h2><small>{edits.length} / 24</small></div>
          {edits.length === 0 ? <p>应用后可回到这里继续修改。</p> :
            <ol>{edits.map((edit, index) => <li key={edit.view.id}>
              <button type="button" className="edit-entry" disabled={locked} aria-pressed={edit === current} onClick={() => select(editForm(edit))}>
                <span>{index + 1}</span><strong>{edit.view.eraseOnly ? '擦除 · ' + (edit.view.original || '手动选区') : edit.view.text}</strong><Icon name="edit" />
              </button>
              <button className="tool-button" type="button" aria-label={'删除第 ' + (index + 1) + ' 处'} disabled={locked} onClick={() => deleteEdit(edit)}><Icon name="trash" /></button>
            </li>)}</ol>}
        </section>
      </aside>
    </div>
    {dialog === 'export' && <ExportDialog project={project} pending={selected && !applied} close={closeDialog} />}
  </>
}
