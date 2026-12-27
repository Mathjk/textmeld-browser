import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { exportImage, formats, recentProjects, removeProject, type Format, type Project } from './browser/draft-store'
import { message } from './usePreview'
import { defaultFont, rememberFont } from './drafts'
import Icon from './Icon'

export function useUrl(blob?: Blob) {
  const [item, setItem] = useState<{ url: string; blob: Blob }>()
  useLayoutEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    setItem({ url, blob })
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return item?.blob === blob ? item?.url : undefined
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="panel modal" aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <div className="panel-header">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="tool-button" onClick={close} aria-label="关闭"><Icon name="close" /></button>
    </div>
    <div className="modal-content">{children}</div>
  </dialog>
}

export function Help({ close }: { close: () => void }) {
  const [preference, setPreference] = useState(defaultFont)
  const [warning, setWarning] = useState('')
  return <Dialog title="编辑帮助与设置" close={close}>
    <label className="row">新增选区的默认字体
      <select value={preference} onChange={(event) => {
        try {
          rememberFont(event.currentTarget.value === 'system-serif')
          setPreference(defaultFont())
        } catch { setWarning('浏览器未允许保存字体偏好。') }
      }}>
        <option value="auto">系统黑体 · 自动字重</option>
        <option value="system-serif">系统宋体</option>
      </select>
    </label>
    {warning && <p className="warning" role="alert">{warning}</p>}
    <p>拖动框选一行文字，或用画笔覆盖要修改的字。也可以先用「整图找字」定位，再点选识别框。</p>
    <p>输入新文字后，画布会显示预览。点击「应用这一处」后，改动才会写入导出图片。要原样去掉文字，选择「仅擦除」。</p>
    <p>遇到艺术字或漏识别，可用「手动修补」。此时会填补选区的全部像素，建议紧贴笔画涂抹。</p>
    <h3>快捷键</h3>
    <dl className="shortcuts">
      {[['框选 / 画笔 / 移动', 'R / B / H'], ['撤销 / 重做', 'Ctrl Z / Ctrl Shift Z'], ['应用这一处', 'Ctrl Enter'],
        ['放大 / 缩小 / 适应', '+ / − / 0'], ['原图对比', 'C'], ['退出对比或取消选区', 'Esc']].map(([label, key]) =>
        <div key={label}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}
    </dl>
    <p>macOS 用 ⌘ 代替 Ctrl。原图、草稿和字体保存在此浏览器，清除站点数据会移除它们。下载开放字体时会访问 GitHub。</p>
    <a href="./NOTICE.md" target="_blank" rel="noreferrer">第三方资源与许可</a>
  </Dialog>
}

function Thumbnail({ source }: { source: Project['source'] }) {
  const url = useUrl(source.blob)
  return <img src={url} alt="" loading="lazy" />
}

export function Library({ current, open, close, removed }: {
  current?: Project; open: (id: string) => void; close: () => void; removed: () => void
}) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof recentProjects>>>()
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  useEffect(() => {
    void recentProjects().then(setItems).catch(() => setError('无法读取草稿箱，请检查浏览器存储权限。'))
  }, [])

  async function discard(item: Pick<Project, 'id' | 'version' | 'source'>) {
    if (!confirm('永久删除「' + item.source.name + '」及其中的改动？')) return
    setDeleting(true)
    try {
      await removeProject(item)
      setItems((previous) => previous?.filter((entry) => entry.id !== item.id))
      if (current?.id === item.id) removed()
    } catch (cause) { setError(message(cause)) }
    finally { setDeleting(false) }
  }
  return <Dialog title="本地草稿箱" close={close}>
    <p>草稿只保存在当前浏览器。点击图片可继续编辑。</p>
    {error && <p className="error" role="alert">{error}</p>}
    {!items && !error && <p role="status">正在读取…</p>}
    {items?.length === 0 && <p>还没有草稿。打开图片后会自动保存。</p>}
    <ul className="library">{items?.map((item) => <li key={item.id}>
      <button className="project-link" type="button" onClick={() => open(item.id)} disabled={deleting}>
        <Thumbnail source={item.source} />
        <span><strong>{item.source.name}</strong>
          <small>{item.source.width} × {item.source.height} · {item.count} 处改动</small>
          <small>{item.modified ? new Date(item.modified).toLocaleString('zh-CN') : '旧版草稿'} {item.id === current?.id && '· 当前图片'}</small>
        </span>
      </button>
      <button className="tool-button" type="button" aria-label={'删除草稿 ' + item.source.name} onClick={() => void discard(item)} disabled={deleting}>
        <Icon name="trash" />
      </button>
    </li>)}</ul>
  </Dialog>
}

export function ExportDialog({ project, close, pending }: { project: Project; close: () => void; pending: boolean }) {
  const [format, setFormat] = useState<Format>('png')
  const [quality, setQuality] = useState(94)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const name = project.source.name.replace(/\.[^.]+$/, '') + '-TextMeld.' + format
  async function save(copy: boolean) {
    setBusy(true)
    setError('')
    try {
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportImage(project, 'png', 100) })])
        setCopied(true)
      } else {
        const data = await exportImage(project, format, quality)
        const link = document.createElement('a')
        link.href = URL.createObjectURL(data)
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
        close()
      }
    } catch (cause) { setError(copy ? '无法写入剪贴板，请允许访问或使用下载。' : message(cause)) }
    finally { setBusy(false) }
  }
  return <Dialog title="导出图片" close={close}>
    <p>{project.source.width} × {project.source.height} px · 已应用 {project.edits.length} 处改动</p>
    {pending && <p className="warning" role="alert">当前预览尚未应用，导出只包含已应用的改动。</p>}
    <div className="segmented" aria-label="图片格式" role="group">{(Object.keys(formats) as Format[]).map((value) =>
      <button key={value} disabled={busy} type="button" aria-pressed={value === format} onClick={() => setFormat(value)}>{value.toUpperCase()}</button>)}</div>
    {format !== 'png' && <label className="adjustment">图像质量<input type="range" min={40} max={100} value={quality}
      onChange={(event) => setQuality(event.currentTarget.valueAsNumber)} /><span>{quality}%</span></label>}
    <p className="file-name">{name}</p>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="modal-actions">
      {navigator.clipboard && typeof ClipboardItem !== 'undefined' && <button type="button" className="button button-secondary" disabled={busy}
        onClick={() => void save(true)}><Icon name={copied ? 'check' : 'copy'} />{copied ? '已复制' : '复制 PNG'}</button>}
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void save(false)}>
        <Icon name="download" />{busy ? '正在生成…' : '下载图片'}</button>
    </div>
  </Dialog>
}
