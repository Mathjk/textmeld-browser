import { useEffect, useRef, useState } from 'react'
import { initializeModels, modelsDownloaded, unsupported } from './browser/runtime'
import Icon from './Icon'

export default function BrowserSetup({ ready, onReady }: { ready: boolean; onReady: () => void }) {
  const [checking, setChecking] = useState(true)
  const [progress, setProgress] = useState<{ label: string; value: number }>()
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const unavailable = unsupported()
  useEffect(() => {
    let mounted = true
    void modelsDownloaded().then((cached) => {
      if (!mounted) return
      if (cached) onReady()
      setChecking(false)
    })
    return () => { mounted = false; active.current?.abort() }
  }, [onReady])

  async function download() {
    const controller = new AbortController()
    active.current = controller
    setError('')
    setProgress({ label: '正在检查本地资源', value: 0 })
    try {
      await initializeModels((label, value) => setProgress({ label, value }), controller.signal)
      onReady()
    } catch (cause) {
      if (controller.signal.aborted) setError('下载已取消，已校验的文件会保留。')
      else if (cause instanceof DOMException && cause.name === 'QuotaExceededError') setError('本地空间不足，请释放空间后重试。')
      else setError(cause instanceof Error && cause.name !== 'TypeError' ? cause.message : '下载未完成，请检查网络后重试。')
    } finally {
      active.current = null
      setProgress(undefined)
    }
  }

  if (ready) return null
  return <section className="resources" aria-label="识别资源">
    <Icon name="chip" />
    <div>
      <strong>{progress ? progress.label + ' · ' + Math.round(progress.value * 100) + '%' : '本地识别引擎'}</strong>
      {progress ? <progress aria-label="识别资源下载进度" max={1} value={progress.value} /> :
        <p>{unavailable || '首次下载约 53 MiB，完成后可离线改字。'}</p>}
      {error && <p role="alert" className="warning">{error}</p>}
    </div>
    {!unavailable && <button type="button" className="button button-secondary" disabled={checking}
      onClick={() => progress ? active.current?.abort() : void download()}>
      <Icon name={progress ? 'close' : 'download'} />{checking ? '检查中' : progress ? '取消' : error ? '继续下载' : '下载识别资源'}
    </button>}
  </section>
}
