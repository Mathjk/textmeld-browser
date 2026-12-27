import type { WorkerActions } from './types'

export const siteBase = new URL('./', document.baseURI).href
const resource = (path: string) => new URL(path, siteBase).href
const cacheName = 'textmeld-models-v1'
let worker: Worker | undefined
let initializing: Promise<void> | undefined
let sequence = 0

type Progress = (label: string, progress: number) => void
type FileInfo = { size: number; sha256: string }
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }
const pending = new Map<number, Pending>()

export function unsupported() {
  if (!window.isSecureContext) return '请使用 HTTPS 或 localhost 打开编辑器。'
  if (!window.caches || !window.crypto?.subtle) return '请允许此站点使用浏览器缓存。'
  const missing = ['Worker', 'OffscreenCanvas', 'createImageBitmap', 'WebAssembly'].filter((key) => !(key in window))
  if (missing.length) return '浏览器缺少 ' + missing.join('、') + '，请换用新版 Chrome 或 Edge。'
  return ''
}

async function manifest() {
  const response = await fetch(resource('model-files.json'))
  if (!response.ok) throw new Error('无法读取识别资源清单。')
  return Object.entries(await response.json() as Record<string, FileInfo>)
}

async function valid(bytes: ArrayBuffer, info: FileInfo) {
  if (bytes.byteLength !== info.size) return false
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') === info.sha256
}

async function cached(cache: Cache, url: string, info: FileInfo) {
  const response = await cache.match(url)
  if (!response) return false
  if (await valid(await response.arrayBuffer(), info)) return true
  await cache.delete(url)
  return false
}

export async function modelsDownloaded() {
  try {
    if (unsupported()) return false
    const cache = await caches.open(cacheName)
    for (const [file, info] of await manifest()) {
      if (!await cached(cache, resource('models/' + file), info)) return false
    }
    return true
  } catch { return false }
}

async function download(url: string, info: FileInfo, report: (bytes: number) => void, signal?: AbortSignal) {
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (!response.ok || !response.body) throw new Error('下载失败，请检查网络后重试。')
  const reader = response.body.getReader()
  const bytes = new Uint8Array(info.size)
  let offset = 0
  while (true) {
    const part = await reader.read()
    if (part.done) break
    if (offset + part.value.length > info.size) {
      await reader.cancel()
      throw new Error('资源大小与清单不一致，请刷新后重试。')
    }
    bytes.set(part.value, offset)
    offset += part.value.length
    report(offset)
  }
  if (offset !== info.size || !await valid(bytes.buffer, info)) throw new Error('资源校验失败，请重试下载。')
  return new Response(bytes, { headers: { 'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream' } })
}

function stop(cause: Error) {
  worker?.terminate()
  worker = undefined
  initializing = undefined
  for (const entry of pending.values()) entry.reject(cause)
  pending.clear()
}

function request(action: string, data: unknown): Promise<unknown> {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    try { worker!.postMessage({ id, action, data }) }
    catch (error) { pending.delete(id); reject(error) }
  })
}

async function start(onProgress?: Progress, signal?: AbortSignal) {
  const cache = await caches.open(cacheName)
  const files = await manifest()
  if (import.meta.env.PROD && navigator.serviceWorker && !navigator.serviceWorker.controller) {
    // Let the initial worker take control before requesting the engine files,
    // so that they will also be available on the first offline restart.
    await Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(resolve, 3000))])
  }
  const total = files.reduce((sum, [, item]) => sum + item.size, 0)
  let done = 0
  for (const [file, info] of files) {
    signal?.throwIfAborted()
    const url = resource('models/' + file)
    if (!await cached(cache, url, info)) {
      if (!onProgress) throw new Error('识别资源已过期，请重新下载。')
      const response = await download(url, info, (bytes) => onProgress('正在下载识别模型', (done + bytes) / total * .8), signal)
      await cache.put(url, response)
    }
    done += info.size
  }
  signal?.throwIfAborted()
  onProgress?.('正在加载图像引擎', .84)
  worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    const entry = pending.get(data.id)
    if (!entry) return
    pending.delete(data.id)
    if (data.error) entry.reject(new Error(data.error))
    else entry.resolve(data.result)
  }
  worker.onerror = worker.onmessageerror = () => stop(new Error('图像引擎异常，请重试。'))
  const abort = () => stop(new Error('已取消下载。'))
  signal?.addEventListener('abort', abort, { once: true })
  const timer = window.setTimeout(() => stop(new Error('图像引擎启动超时，请检查网络并重试。')), 90_000)
  try {
    await request('load', { base: siteBase })
    onProgress?.('识别模型已就绪', 1)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

export function initializeModels(onProgress?: Progress, signal?: AbortSignal) {
  initializing ??= start(onProgress, signal).catch((error) => { stop(error); throw error })
  return initializing
}

export async function vision<T, K extends keyof WorkerActions = keyof WorkerActions>(action: K, data: WorkerActions[K], signal?: AbortSignal) {
  signal?.throwIfAborted()
  await initializeModels()
  signal?.throwIfAborted()
  const result = await request(action, data) as T
  signal?.throwIfAborted()
  return result
}
