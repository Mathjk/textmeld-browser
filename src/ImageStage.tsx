import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { paintMarks, rectangleBounds } from './image'
import type { Mark, Point, SourceImage, Tool } from './image'
import type { Edit } from './drafts'
import type { Box } from './browser/types'
import { useUrl } from './components'
import Icon from './Icon'

type Layer = Pick<Edit, 'prepared' | 'patch'>
type Props = {
  image: SourceImage
  layers: Layer[]
  compare: boolean
  zoom: number
  tool: Tool
  brushSize: number
  marks: readonly Mark[]
  editable: boolean
  preview: boolean
  lines: Box[]
  onMark: (mark: Mark, resize?: boolean) => void
}

type Gesture =
  | { pointer: number; mark: Mark; resize: boolean }
  | { pointer: number; scroll: { left: number; top: number }; position: Point }

function position(box: Box, image: SourceImage) {
  return { left: box.x / image.width * 100 + '%', top: box.y / image.height * 100 + '%',
    width: box.width / image.width * 100 + '%', height: box.height / image.height * 100 + '%' }
}

function Patch({ layer, image }: { layer: Layer; image: SourceImage }) {
  const url = useUrl(layer.patch)
  return <img className="patch" src={url} alt="" style={position(layer.prepared.crop, image)} draggable={false} />
}

function pointAt(event: ReactPointerEvent<HTMLCanvasElement>, image: SourceImage): Point {
  const bounds = event.currentTarget.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(image.width, (event.clientX - bounds.left) * image.width / bounds.width)),
    y: Math.max(0, Math.min(image.height, (event.clientY - bounds.top) * image.height / bounds.height)),
  }
}

function extendMark(mark: Mark, point: Point): Mark {
  if (mark.kind === 'rectangle') return { ...mark, end: point }
  const previous = mark.points.at(-1)!
  if (mark.points.length >= 1024 || Math.hypot(point.x - previous.x, point.y - previous.y) < 0.5) return mark
  return { ...mark, points: [...mark.points, point] }
}

function ComparisonDivider({ stage, position, onPosition }: {
  stage: RefObject<HTMLDivElement | null>
  position: number
  onPosition: (position: number) => void
}) {
  const drag = useRef<{ pointer: number; offset: number } | null>(null)

  function begin(event: ReactPointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    const bounds = stage.current?.getBoundingClientRect()
    if (!bounds?.width) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointer: event.pointerId, offset: event.clientX - bounds.left - bounds.width * position / 100 }
  }

  function move(event: ReactPointerEvent<HTMLSpanElement>) {
    const gesture = drag.current
    if (gesture?.pointer !== event.pointerId) return
    const bounds = stage.current?.getBoundingClientRect()
    if (!bounds?.width) return
    const next = 100 * (event.clientX - bounds.left - gesture.offset) / bounds.width
    onPosition(Math.round(Math.max(0, Math.min(100, next))))
  }

  function stop(event: ReactPointerEvent<HTMLSpanElement>) {
    if (drag.current?.pointer === event.pointerId) drag.current = null
  }

  function keyDown(event: KeyboardEvent<HTMLSpanElement>) {
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown': next = position - 1; break
      case 'ArrowRight':
      case 'ArrowUp': next = position + 1; break
      case 'PageDown': next = position - 10; break
      case 'PageUp': next = position + 10; break
      case 'Home': next = 0; break
      case 'End': next = 100; break
      default: return
    }
    event.preventDefault()
    onPosition(Math.max(0, Math.min(100, next)))
  }

  return <div className="compare-divider" data-split={position > 0 && position < 100} style={{ left: `${position}%` }}>
    <span className="compare-handle" role="slider" tabIndex={0} aria-label="图片对比手柄"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={position}
      aria-valuetext={`原图 ${position}%，结果 ${100 - position}%`}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={(event) => { move(event); stop(event) }}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={keyDown}>
      <Icon name="split" />
    </span>
  </div>
}

export default function ImageStage({ image, layers, compare, zoom, tool, brushSize, marks, editable, preview, lines, onMark }: Props) {
  const sourceUrl = useUrl(image.blob)
  const viewport = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const active = useRef<Gesture | null>(null)
  const [viewportSize, setViewportSize] = useState({ width: 320, height: 360 })
  const [draft, setDraft] = useState<Mark | null>(null)
  const [divider, setDivider] = useState(50)
  const scale = Math.max(0.01, Math.min((viewportSize.width - 48) / image.width, (viewportSize.height - 48) / image.height, 1.6))
  const displayScale = scale * zoom
  const current = draft ?? marks[0]
  const bounds = current?.kind === 'rectangle' ? rectangleBounds(current) : undefined

  useLayoutEffect(() => {
    const node = viewport.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setViewportSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, image.width, image.height)
    if (!compare && !lines.length && (draft || !preview)) {
      if (!draft || draft.kind === 'brush' && marks[0]?.kind === 'brush') paintMarks(context, marks, 'rgba(230, 83, 42, 0.15)')
      if (draft) paintMarks(context, [draft], 'rgba(230, 83, 42, 0.2)')
    }
  }, [image, marks, draft, compare, preview, lines])

  useLayoutEffect(() => {
    const node = viewport.current
    if (!node) return
    const x = bounds ? (bounds.x + bounds.right) / 2 : image.width / 2
    const y = bounds ? (bounds.y + bounds.bottom) / 2 : image.height / 2
    node.scrollLeft = x * displayScale + 24 - node.clientWidth / 2
    node.scrollTop = y * displayScale + 24 - node.clientHeight / 2
  }, [zoom])

  function begin(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!editable || event.button !== 0 || active.current) return
    const node = viewport.current!
    event.currentTarget.setPointerCapture(event.pointerId)

    if (tool === 'pan' || compare) {
      active.current = {
        pointer: event.pointerId,
        scroll: { left: node.scrollLeft, top: node.scrollTop },
        position: { x: event.clientX, y: event.clientY },
      }
      return
    }

    const point = pointAt(event, image)
    let start = point
    if (tool === 'rectangle' && bounds) {
      const { x, y, right, bottom } = bounds
      const radius = (event.pointerType === 'touch' ? 18 : 10) / displayScale
      for (const xx of [x, right]) for (const yy of [y, bottom]) {
        if (Math.hypot(xx - point.x, yy - point.y) <= radius) {
          start = { x: xx === x ? right : x, y: yy === y ? bottom : y }
        }
      }
    }
    const mark: Mark = tool === 'rectangle'
      ? { kind: 'rectangle', start, end: point }
      : { kind: 'brush', points: [point], diameter: brushSize }
    active.current = { pointer: event.pointerId, mark, resize: start !== point }
    setDraft(mark)
  }

  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    const gesture = active.current
    if (!gesture || gesture.pointer !== event.pointerId) return
    if ('scroll' in gesture) {
      viewport.current?.scrollTo(
        gesture.scroll.left - (event.clientX - gesture.position.x),
        gesture.scroll.top - (event.clientY - gesture.position.y),
      )
    } else {
      gesture.mark = extendMark(gesture.mark, pointAt(event, image))
      setDraft(gesture.mark)
    }
  }

  function finish(event: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) {
    const gesture = active.current
    if (!gesture || gesture.pointer !== event.pointerId) return
    active.current = null
    setDraft(null)
    if (cancelled || !editable || !('mark' in gesture)) return

    const mark = extendMark(gesture.mark, pointAt(event, image))
    if (mark.kind === 'rectangle' && (Math.abs(mark.start.x - mark.end.x) < 2 || Math.abs(mark.start.y - mark.end.y) < 2)) return
    onMark(mark, gesture.resize)
  }

  return <>
    <div className="image-viewport stage-grid" ref={viewport}>
      <div className="image-centering">
        <div className="image-stage" ref={stage} style={{ width: image.width * displayScale, height: image.height * displayScale }}>
          <img className="base-image" src={sourceUrl} alt="画布图像" draggable={false} />
          <div className="patches" style={compare ? { clipPath: 'inset(0 0 0 ' + divider + '%)' } : undefined}>
            {layers.map((layer, index) => <Patch key={index} layer={layer} image={image} />)}
          </div>
          <canvas ref={canvas} aria-label="图片选区画布" width={image.width} height={image.height}
            className={'selection-canvas tool-' + (compare ? 'pan' : tool)}
            onPointerDown={begin} onPointerMove={move}
            onPointerUp={(event) => finish(event, false)}
            onPointerCancel={(event) => finish(event, true)}
            onLostPointerCapture={(event) => finish(event, true)}
            onContextMenu={(event) => event.preventDefault()} />
          {!compare && bounds && !lines.length && <div className="selection-box"
            style={position({ x: bounds.x, y: bounds.y, width: bounds.right - bounds.x, height: bounds.bottom - bounds.y }, image)}>
            <i /><i /><i /><i />
          </div>}
          {!compare && lines.map(({ x, y, width, height }, index) => <button type="button" key={index}
            className="detected" aria-label={'选择第 ' + (index + 1) + ' 个文字区域'} disabled={!editable}
            style={position({ x, y, width, height }, image)}
            onClick={() => onMark({ kind: 'rectangle', start: { x, y }, end: { x: x + width, y: y + height } })} />)}
          {compare && <>
            <ComparisonDivider stage={stage} position={divider} onPosition={setDivider} />
            {divider >= 12 && <span className="compare-tag compare-original">原图</span>}
            {divider <= 88 && <span className="compare-tag compare-result">结果</span>}
          </>}
        </div>
      </div>
    </div>
    {compare && <label className="comparison-control">
      <span>原图</span>
      <input type="range" aria-label="原图和结果对比" min="0" max="100" value={100 - divider} onChange={(event) => setDivider(100 - event.currentTarget.valueAsNumber)} />
      <span>结果</span>
    </label>}
  </>
}
