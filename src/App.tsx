import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { createProject, openProject, type Project } from './browser/draft-store'
import { initialForm, type Form } from './drafts'
import { limits, prepareImage } from './image'
import BrowserSetup from './BrowserSetup'
import Icon from './Icon'
import { Help, Library } from './components'
import Sample, { sampleArea, sampleImage } from './Sample'
import Editor from './Editor'
import { message } from './usePreview'
import { version } from '../package.json'
import './styles.css'

type Workspace = { project: Project; form: Form }

export default function App() {
  const [current, setCurrent] = useState<Workspace>()
  const [epoch, setEpoch] = useState(0)
  const [dialog, setDialog] = useState<'help' | 'library' | 'export'>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [ready, setReady] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  const readyNow = useCallback(() => setReady(true), [])
  const locked = saving || loading

  useEffect(() => {
    let mounted = true
    const controller = new AbortController()
    void openProject(undefined, controller.signal).then((workspace) => {
      if (mounted) setCurrent(workspace)
    }).catch(() => {
      if (mounted) setError('上次的草稿未能恢复。可尝试从草稿箱打开，或导入图片继续。')
    }).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false; controller.abort() }
  }, [])

  const load = useCallback(async (source: File | string) => {
    if (locked) return
    if (current?.project.temporary && !confirm('当前草稿未能保存。切换后将丢失改动，仍要继续吗？')) return
    setLoading(true)
    setError('')
    setDialog(undefined)
    try {
      let workspace: Workspace | undefined
      if (typeof source === 'string' && source !== 'sample') workspace = await openProject(source)
      else {
        const demo = source === 'sample'
        const image = demo ? await sampleImage() : await prepareImage(source as File)
        const project = await createProject(image)
        workspace = { project, form: demo ? { ...initialForm(), marks: [sampleArea], text: '春日来信' } : initialForm() }
      }
      if (workspace) {
        setCurrent(workspace)
        setEpoch((value) => value + 1)
        window.scrollTo(0, 0)
      }
    } catch (cause) { setError(message(cause)) }
    finally { setLoading(false) }
  }, [locked, current])

  useEffect(() => {
    function paste(event: ClipboardEvent) {
      if (dialog || locked) return
      const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith('image/'))
      if (!file) return
      event.preventDefault()
      void load(file)
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [load, dialog, locked])

  function drag(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = dialog || locked ? 'none' : 'copy'
    if (event.type === 'dragenter') {
      depth.current++
      if (!dialog && !locked) setDragging(true)
    }
    if (event.type === 'dragleave' && --depth.current <= 0) {
      depth.current = 0
      setDragging(false)
    }
    if (event.type === 'drop') {
      setDragging(false)
      depth.current = 0
      if (!dialog && !locked && event.dataTransfer.files[0]) void load(event.dataTransfer.files[0])
    }
  }

  function close() { setDialog(undefined) }
  function chooseFile() { input.current?.click() }
  function home() {
    if (current?.project.temporary && !confirm('当前草稿未能保存。退出后将丢失改动，仍要继续吗？')) return
    setCurrent(undefined)
    setError('')
    close()
  }

  return <div className="app" onDragEnter={drag} onDragOver={drag} onDragLeave={drag} onDrop={drag}>
    <input ref={input} hidden type="file" aria-label="选择图片文件" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
      onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void load(file)
      }} />
    <header className="topbar">
      <div className="topbar-inner">
        <button type="button" className="brand" onClick={home} disabled={locked} title="返回首页">
          <span className="brand-icon"><Icon name="brand" /></span>TextMeld<span className="brand-sub">图片改字</span>
        </button>
        <nav aria-label="工作区">
          <span className="local-status"><i />本地处理</span>
          <button className="tool-button" type="button" disabled={locked} onClick={() => setDialog('library')}><Icon name="folder" />草稿箱</button>
          <button className="tool-button" type="button" aria-label="编辑帮助、设置与快捷键" title="编辑帮助、设置与快捷键" onClick={() => setDialog('help')}>
            <Icon name="settings" /><span className="wide">帮助与设置</span>
          </button>
          {current && <button className="button button-primary" type="button" onClick={() => setDialog('export')}
            disabled={locked || !current.project.edits.length} title="应用改动后导出"><Icon name="download" />导出<span className="wide">图片</span></button>}
        </nav>
      </div>
    </header>
    <main className={current ? 'workspace editing' : 'workspace welcome'}>
      {error && <div className="error notice" role="alert">{error}<button type="button" className="tool-button" aria-label="关闭提示" onClick={() => setError('')}><Icon name="close" /></button></div>}
      {!current && <section className="start panel">
        <div className="welcome-copy">
          <div className="welcome-icon"><Icon name="photo" /><span><Icon name="plus" /></span></div>
          <h1>修改图片中的文字</h1>
          <p>拖入一张图片，或直接粘贴截图。</p>
          <button className="button button-primary big" type="button" disabled={locked} onClick={chooseFile}>
            <Icon name="upload" />{loading ? '正在读取…' : '选择图片'}
          </button>
          <small>PNG、JPG、WebP · 最大 {limits.max_image_bytes / 1024 / 1024} MB</small>
        </div>
        <Sample open={() => void load('sample')} disabled={locked} />
      </section>}
      <BrowserSetup ready={ready} onReady={readyNow} />
      {current && <Editor key={epoch} project={current.project} initial={current.form} ready={ready} disabled={locked}
        setSaving={setSaving} chooseFile={chooseFile} setProject={(project) => setCurrent({ ...current, project })}
        dialog={dialog} closeDialog={close} />}
      {!current && <footer><span><Icon name="shield" />图片和草稿仅保存在此浏览器</span><span>TextMeld v{version}</span></footer>}
    </main>
    {dragging && <div className="drop-overlay">松开以打开图片</div>}
    {dialog === 'help' && <Help close={close} />}
    {dialog === 'library' && <Library current={current?.project} open={(id) => void load(id)} close={close} removed={() => { setCurrent(undefined); close() }} />}
  </div>
}
