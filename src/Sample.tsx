import { useEffect, useRef, useState } from 'react'
import { encode } from './image'
import Icon from './Icon'

const width = 1200, height = 810
export const sampleArea = { kind: 'rectangle', start: { x: 72, y: 110 }, end: { x: 635, y: 269 } } as const

// An editable local fixture. The title stays on a flat patch of sky, with
// different sizes, scripts and textures elsewhere for trying the editor.
function postcard(canvas: HTMLCanvasElement, title: string) {
  canvas.width = width
  canvas.height = height
  const d = canvas.getContext('2d')!
  let seed = 1027
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const ink = '#143f41'
  const sun = '#e95b31'
  const paper = '#fff2d6'
  function fill(color: string, x: number, y: number, w: number, h: number) {
    d.fillStyle = color
    d.fillRect(x, y, w, h)
  }
  function label(text: string, x: number, y: number, size: number, weight: number, color: string, spacing = 0) {
    d.font = weight + ' ' + size + 'px "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",Arial,sans-serif'
    d.fillStyle = color
    d.letterSpacing = spacing + 'px'
    d.fillText(text, x, y)
    d.letterSpacing = '0px'
  }
  function polygon(points: number[][], color: string) {
    d.beginPath()
    for (const [x, y] of points) d.lineTo(x, y)
    d.closePath()
    d.fillStyle = color
    d.fill()
  }
  fill(paper, 0, 0, width, height)
  const sky = d.createLinearGradient(0, 270, 0, 555)
  sky.addColorStop(0, paper)
  sky.addColorStop(1, '#fac587')
  d.fillStyle = sky
  d.fillRect(0, 270, width, 300)
  d.beginPath()
  d.arc(935, 297, 161, 0, Math.PI * 2)
  d.fillStyle = sun
  d.fill()
  for (let i = 0; i < 7; i++) {
    fill('#ffebc97d', 810 + random() * 160, 288 + i * 19, 160 + random() * 140, 1 + i / 2)
  }
  function ridge(points: number[][], color: string, bottom: number, roughness: number) {
    const outline = [[points[0][0], bottom]]
    let noise = 0
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i]
      for (let x = ax; x < bx; x += 2) {
        noise = noise * .85 + (random() - .5) * roughness
        outline.push([x, ay + (by - ay) * (x - ax) / (bx - ax) + noise])
      }
    }
    polygon([...outline, [points.at(-1)![0], bottom]], color)
  }
  ridge([[0,407],[72,372],[160,406],[300,390],[412,419],[484,389],[551,409],[710,337],[795,391],[852,363],[966,425],[1200,306]], '#e8a975', 552, 4)
  ridge([[0,345],[118,402],[205,426],[252,401],[355,443],[462,422],[508,446],[625,425],[692,461],[846,404],[885,420],[1109,319],[1200,362]], '#95ada0', 552, 5)
  ridge([[0,424],[186,476],[333,457],[492,499],[639,472],[748,486],[963,438],[1052,381],[1111,399],[1200,327]], '#4d8984', 552, 5)
  fill('#81b8ae', 0, 542, width, 280)
  for (let i = 0; i < 580; i++) {
    const x = random() * width, y = 545 + random() * 265
    fill(Math.abs(x - 898) < random() * 180 ? '#fff1bc' : random() > .5 ? '#f9deae65' : '#217c7e43', x, y, random() * 94 + 10, 1 + random() * 3)
  }
  ridge([[0,350],[64,397],[170,434],[262,491],[336,472],[420,516],[514,519],[630,560]], '#247174', 558, 5)
  ridge([[854,566],[957,503],[1022,487],[1067,440],[1110,430],[1200,367]], '#1a5a60', 566, 5)
  ridge([[0,443],[94,465],[171,529],[289,576],[357,583],[430,615]], '#154d53', 613, 6)
  function tree(x: number, y: number, h: number) {
    fill(ink, x - h * .012, y - h, h * .024, h)
    for (let n = 1; n < 10; n++) {
      const top = y - h * (1.12 - n * .083)
      for (const sign of [-1, 1]) {
        const extent = sign * h * (.03 + n * .012) * (.82 + random() * .32)
        polygon([[x, top], [x + extent * .62, top + h * .12], [x + extent, top + h * .17],
          [x + extent * .44, top + h * .15], [x, top + h * .2]], ink)
      }
    }
  }
  const bank = [[0,598],[102,626],[210,662],[273,705],[393,724],[523,792],[617,816]]
  ridge(bank, ink, 815, 6)
  for (let i = 0; i < 68; i++) {
    const x = random() * 474
    tree(x, 623 + x * .42, (480 - x) * (.09 + random() * .23))
  }
  tree(61, 670, 225)
  tree(145, 729, 194)
  ridge([[940,813],[1035,766],[1100,743],[1200,697]], ink, 817, 6)
  for (let i = 0; i < 18; i++) tree(1070 + random() * 150, 761, random() * 145)
  polygon([[723,626],[772,626],[766,632],[731,632]], ink)
  polygon([[748,619],[748,552],[719,619]], paper)
  polygon([[752,619],[752,569],[769,619]], '#ed6836')
  for (const [x, y, r] of [[673,248,18],[731,197,24],[788,227,12],[602,310,14]]) {
    d.strokeStyle = ink
    d.lineWidth = 3.3
    d.beginPath()
    d.moveTo(x-r, y-4)
    d.quadraticCurveTo(x-4,y-3,x,y+6)
    d.quadraticCurveTo(x+3,y-5,x+r,y-10)
    d.stroke()
  }
  label('FIELD NOTES    /    01', 88, 80, 22, 700, sun, 4)
  label(title, 84, 240, 130, 700, ink, 5)
  label('MOUNTAINS   &   SEA', 91, 310, 23, 600, ink, 8)
  const pixels = d.getImageData(0, 0, width, height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() - .5) * (3 + 19 * Math.min(1, Math.max(0, (i / (width * 4) - 260) / 115)))
    for (let c = 0; c < 3; c++) pixels.data[i + c] += grain
  }
  d.putImageData(pixels, 0, 0)
}

export async function sampleImage() {
  const canvas = document.createElement('canvas')
  postcard(canvas, '山海之间')
  return { name: '山海之间.png', width, height, blob: await encode(canvas, 'image/png') }
}

export default function Sample({ open, disabled }: { open: () => void; disabled: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    if (canvas.current) postcard(canvas.current, changed ? '春日来信' : '山海之间')
  }, [changed])
  return <div className="sample">
    <button className="postcard" type="button" onClick={open} disabled={disabled} aria-label="编辑山海之间示例图">
      <canvas ref={canvas} width={width} height={height} />
      <span className="sample-box"><i /><i /><i /><i /></span>
    </button>
    <div className="sample-caption">
      <button className="tool-button" type="button" onClick={() => setChanged(!changed)}>
        <Icon name="compare" />{changed ? '查看示例原图' : '查看替换示例'}
      </button>
      <button className="tool-button link" type="button" onClick={open} disabled={disabled}>试用这张图<Icon name="arrow" /></button>
    </div>
  </div>
}
