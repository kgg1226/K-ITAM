// 그린 구성도 → PNG(03-flows 48 "저장"). 화면과 같은 배치 · 같은 토큰 색으로 캔버스에 다시 그린다(클라우드 탭의 `cloud-map-png.ts` 와 같은 방식).
// 저장하기 전 브라우저에서만 실행한다. 2배로 그려 글자가 흐리지 않게 한다.
import { NODE_H, NODE_W, extentOf, linkPath, type Drawing } from '../drawing'
import { DRAW_ICONS } from './network-draw-icons'

const SCALE = 2
const PAD = 24

/** 색은 늘 밝은 테마로 읽는다 — 저장한 그림은 인쇄 · 심사 제출용이라 그린 사람의 화면 테마를 따르지 않는다(한 번에 읽고 되돌려 화면은 깜빡이지 않는다) */
function lightTokens(root: HTMLElement, names: string[]): string[] {
  const theme = root.dataset.theme
  root.dataset.theme = 'light'
  const css = getComputedStyle(root)
  const out = names.map((n) => css.getPropertyValue(n).trim())
  if (theme === undefined) delete root.dataset.theme
  else root.dataset.theme = theme
  return out
}

export async function drawNetworkPng(d: Drawing, root: HTMLElement): Promise<Blob> {
  const [bg, tx, tx3, bd, bd2, hover, a700] = lightTokens(root, ['--bg', '--tx', '--tx3', '--bd', '--bd2', '--hover', '--a700']) as [string, string, string, string, string, string, string]
  const c = { bg, tx, tx3, bd, bd2, hover, a700 }
  const font = getComputedStyle(document.body).fontFamily || 'sans-serif'
  const minX = Math.min(...d.nodes.map((n) => n.x), ...d.zones.map((z) => z.x))
  const minY = Math.min(...d.nodes.map((n) => n.y), ...d.zones.map((z) => z.y))
  const ext = extentOf(d)
  const w = ext.w - minX + PAD * 2
  const h = ext.h - minY + PAD * 2
  const canvas = document.createElement('canvas')
  canvas.width = w * SCALE
  canvas.height = h * SCALE
  const g = canvas.getContext('2d')
  if (!g) throw new Error('canvas')
  g.scale(SCALE, SCALE)
  g.fillStyle = c.bg
  g.fillRect(0, 0, w, h)
  g.translate(PAD - minX, PAD - minY)
  g.textBaseline = 'middle'

  const text = (s: string, x: number, y: number, size: number, color: string, weight: number, maxW: number) => {
    g.font = `${weight} ${size}px ${font}`
    g.fillStyle = color
    let t = s
    if (g.measureText(t).width > maxW) {
      while (t.length > 1 && g.measureText(`${t}…`).width > maxW) t = t.slice(0, -1)
      t = `${t}…`
    }
    g.fillText(t, x, y)
  }
  for (const z of d.zones) {
    g.beginPath(); g.roundRect(z.x, z.y, z.w, z.h, 8)
    g.fillStyle = c.hover; g.fill(); g.strokeStyle = c.bd; g.lineWidth = 1; g.stroke()
    text(z.name, z.x + 12, z.y + 17, 12, c.tx, 600, z.w - 24)
  }
  const at = new Map(d.nodes.map((n) => [n.id, n]))
  g.strokeStyle = c.tx3; g.lineWidth = 1.5; g.lineJoin = 'round'
  for (const l of d.links) {
    const a = at.get(l.from)
    const b = at.get(l.to)
    if (!a || !b) continue
    g.beginPath()
    linkPath(a, b).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.stroke()
  }
  for (const n of d.nodes) {
    g.beginPath(); g.roundRect(n.x + 0.5, n.y + 0.5, NODE_W - 1, NODE_H - 1, 6)
    g.fillStyle = c.bg; g.fill(); g.strokeStyle = c.bd2; g.lineWidth = 1; g.stroke()
    g.save()
    g.translate(n.x + 11, n.y + (NODE_H - 24) / 2)
    g.strokeStyle = c.a700; g.lineWidth = 1.8; g.lineCap = 'round'; g.lineJoin = 'round'
    g.stroke(new Path2D(DRAW_ICONS[n.kind]))
    g.restore()
    if (n.sub) {
      text(n.name, n.x + 44, n.y + 17, 13, c.tx, 600, NODE_W - 54)
      text(n.sub, n.x + 44, n.y + 33, 12, c.tx3, 400, NODE_W - 54)
    } else text(n.name, n.x + 44, n.y + NODE_H / 2, 13, c.tx, 600, NODE_W - 54)
  }
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'))
}
