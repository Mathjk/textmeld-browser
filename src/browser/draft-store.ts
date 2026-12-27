import { editForm, initialForm } from '../drafts'
import type { Edit, Form } from '../drafts'
import type { SourceImage } from '../image'
import { encode } from '../image'
import { change, read, summaries } from './storage'
import type { Box } from './types'

export type Project = {
  id: string
  version: number
  source: SourceImage
  edits: Edit[]
  selected: string | null
  modified?: number
  operation?: string | null
  temporary?: boolean
}
type Session = { version: number; form: Form }
type Legacy = Form & { image: SourceImage; draftId?: string; pending?: { operationId: string } }

export class Conflict extends Error {
  constructor() { super('此草稿已在其他窗口更新或删除，请从草稿箱重新打开。') }
}

function check(current: Project | undefined, version: number) {
  if (!current || current.version !== version) throw new Conflict()
}

export async function recentProjects() {
  const items = await summaries<Project, Omit<Project, 'edits'> & { count: number }>('drafts',
    ({ id, version, source, edits, selected, modified }) => ({ id, version, source, selected, modified, count: edits.length }))
  return items.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
}

export async function createProject(source: SourceImage): Promise<Project> {
  const project: Project = { id: crypto.randomUUID(), source, version: 0, edits: [], selected: null, modified: Date.now() }
  try {
    await change<Project>('drafts', project.id, () => project)
    return project
  } catch {
    // An unavailable / full database must not prevent a one-off export.
    return { ...project, temporary: true }
  }
}

export async function openProject(id?: string, signal?: AbortSignal) {
  await writes
  const active = id ?? await read<string | Legacy>('sessions', 'active')
  if (!active) return
  const legacy = typeof active === 'object' ? active : undefined
  const key = typeof active === 'string' ? active : active.draftId
  let project = key ? await read<Project>('drafts', key) : undefined
  signal?.throwIfAborted()
  if (!project && legacy?.image) project = await createProject(legacy.image)
  if (!project) {
    if (id) throw new Conflict()
    return
  }
  const activeEdit = project.selected
  const selected = project.edits.find((edit) => edit.view.id === activeEdit)
  let form = selected ? editForm(selected) : initialForm()
  if (legacy && (!legacy.pending || legacy.pending.operationId !== project.operation)) {
    const { image: _image, draftId: _id, pending: _pending, ...input } = legacy
    const oldFont = selected && selected.view.id === input.selected ? editForm(selected).font : undefined
    form = { ...initialForm(), ...input, font: input.font ?? oldFont }
  } else if (!legacy) {
    const session = await read<Session>('sessions', project.id)
    if (session?.version === project.version) form = session.form
  }
  if (form.selected && !project.edits.some(({ view }) => view.id === form.selected)) form.selected = undefined
  return { project, form }
}

let writes = Promise.resolve()
export function saveSession(project: Project, form: Form) {
  if (project.temporary) return Promise.resolve()
  const { id, version } = project
  const write = writes.then(async () => {
    await change<Session>('sessions', id, (previous) => {
      if (previous && previous.version > version) throw new Conflict()
      return { version, form }
    })
    await change<string>('sessions', 'active', () => id)
  })
  writes = write.catch(() => {})
  return write
}

export async function removeProject(project: Pick<Project, 'id' | 'version'>) {
  await writes
  await change<Project>('drafts', project.id, (current) => {
    check(current, project.version)
    return undefined
  })
  await change('sessions', project.id, () => undefined)
  await change<string>('sessions', 'active', (id) => id === project.id ? undefined : id)
}

export async function commit(project: Project, edits: Edit[], selected?: string): Promise<Project> {
  const updated = { ...project, version: project.version + 1, modified: Date.now(), edits, selected: selected ?? null, operation: null }
  if (!project.temporary) {
    await change<Project>('drafts', project.id, (current) => {
      check(current, project.version)
      return updated
    })
  }
  return updated
}

function intersect(a: Box, b: Box): Box | undefined {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : undefined
}

async function paste(draw: CanvasRenderingContext2D, blob: Blob, x = 0, y = 0) {
  const bitmap = await createImageBitmap(blob)
  try { draw.drawImage(bitmap, x, y) } finally { bitmap.close() }
}

function surface({ width, height }: Box | SourceImage) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const draw = canvas.getContext('2d')
  if (!draw) throw new Error('画布内存不足，请缩小图片。')
  return { canvas, draw }
}

async function overlap(original: Edit, next: Edit) {
  const a = original.prepared.crop, b = next.prepared.crop
  const box = intersect(a, b)
  if (!box) return false
  const { draw } = surface(box)
  await paste(draw, original.patch, a.x - box.x, a.y - box.y)
  draw.globalCompositeOperation = 'destination-in'
  await paste(draw, next.patch, b.x - box.x, b.y - box.y)
  return draw.getImageData(0, 0, box.width, box.height).data.some((value, index) => index % 4 === 3 && value > 5)
}

export async function apply(project: Project, next: Edit) {
  const id = next.view.id
  const existing = project.edits.some((item) => item.view.id === id)
  if (!existing && project.edits.length >= 24) throw new Error('单图最多可保留 24 处改动。')
  for (const edit of project.edits) {
    if (edit.view.id !== id && await overlap(edit, next)) throw new Error('与已有改动重叠，请点击对应的改动进行编辑，或调整选区。')
  }
  const edits = existing ? project.edits.map((item) => item.view.id === id ? next : item) : [...project.edits, next]
  return commit(project, edits, id)
}

export const formats = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }
export type Format = keyof typeof formats

export async function exportImage(project: Project, format: Format, quality: number) {
  const { canvas, draw } = surface(project.source)
  try {
    await paste(draw, project.source.blob)
    for (const { patch, prepared } of project.edits) await paste(draw, patch, prepared.crop.x, prepared.crop.y)
    const blob = await encode(canvas, formats[format], quality / 100)
    if (blob.type !== formats[format]) throw new Error('浏览器不支持该格式，请改用 PNG。')
    return blob
  } finally {
    canvas.width = canvas.height = 0
  }
}
