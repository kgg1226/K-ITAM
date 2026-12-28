// 클라우드 탭의 지금 그림 → PNG(03-flows 43 "판으로 저장" · 리뷰 R-294). 화면의 배치 값(`MapLayout`)을 캔버스에 다시 그린다 —
// 화면과 같은 배치 · 같은 토큰 색이다. 서버에 보내기 전 화면에서만 돈다. 2배로 그려 글자가 흐리지 않게 한다.
import type { MapLayout } from '@/core/domain/cloud/map-layout'
import { ko } from '../locales/ko'
import { boxName, boxSub } from './cloud-map-text'

const SCALE = 2

export async function drawCloudMapPng(layout: MapLayout, root: HTMLElement): Promise<Blob> {
  const css = getComputedStyle(root)
  const tok = (n: string, d: string) => css.getPropertyValue(n).trim() || d
  const c = {
    bg: tok('--bg', '#fff'), tx: tok('--tx', '#242424'), tx2: tok('--tx2', '#6a6a6a'), tx3: tok('--tx3', '#717073'), bd: tok('--bd', '#e7e6ec'),
    bd2: tok('--bd2', '#9693a1'), hover: tok('--hover', '#f6f6f8'), a50: tok('--a50', '#edf5f4'), a200: tok('--a200', '#c9dcda'), amber: tok('--amber', '#9d640c'),
  }
  const font = getComputedStyle(document.body).fontFamily || 'sans-serif'
  const canvas = document.createElement('canvas')
  canvas.width = layout.width * SCALE
  canvas.height = layout.height * SCALE
  const g = canvas.getContext('2d')
  if (!g) throw new Error('canvas')
  g.scale(SCALE, SCALE)
  g.fillStyle = c.bg
  g.fillRect(0, 0, layout.width, layout.height)

  const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r) }
  const text = (s: string, x: number, y: number, size: number, color: string, weight = 400, maxW?: number) => {
    g.font = `${weight} ${size}px ${font}`
    g.fillStyle = color
    g.textBaseline = 'top'
    let t = s
    if (maxW && g.measureText(t).width > maxW) {
      while (t.length > 1 && g.measureText(`${t}…`).width > maxW) t = t.slice(0, -1)
      t = `${t}…`
    }
    g.fillText(t, x, y)
  }

  for (const v of layout.vpcs) {
    rr(v.x, v.y, v.w, v.h, 8); g.strokeStyle = c.bd2; g.lineWidth = 1; g.stroke()
    text(`${v.name ?? v.id}  ${v.cidr ?? ''}  ${ko.cloudVpcServers(v.servers)}`, v.x + 12, v.y + 9, 13, c.tx, 600)
    for (const b of v.bands) {
      rr(b.x, b.y, b.w, b.h, 6); g.fillStyle = b.public ? c.a50 : c.hover; g.fill(); g.strokeStyle = b.public ? c.a200 : c.bd; g.stroke()
      text(`${ko.cloudBand(b.public, b.az?.slice(-1) ?? null)}${b.cidr ? ` · ${b.cidr}` : ''}`, b.x + 10, b.y + 6, 12, c.tx2)
    }
  }
  for (const p of layout.peers) {
    g.beginPath(); g.moveTo(p.x, p.y1); g.lineTo(p.x, p.y2); g.strokeStyle = c.tx3; g.stroke()
    text(ko.cloudPeering, p.x + 6, (p.y1 + p.y2) / 2 - 8, 12, c.tx3)
  }
  g.lineWidth = 1.25
  for (const a of layout.arrows) {
    g.beginPath()
    a.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.strokeStyle = c.tx3; g.stroke()
    const [x2, y2] = a.points[a.points.length - 1]!
    const [x1, y1] = a.points[a.points.length - 2] ?? [x2 - 1, y2]
    const ang = Math.atan2(y2 - y1, x2 - x1)
    g.beginPath(); g.moveTo(x2, y2)
    g.lineTo(x2 - 7 * Math.cos(ang - 0.45), y2 - 7 * Math.sin(ang - 0.45))
    g.lineTo(x2 - 7 * Math.cos(ang + 0.45), y2 - 7 * Math.sin(ang + 0.45))
    g.closePath(); g.fillStyle = c.tx3; g.fill()
  }
  g.lineWidth = 1
  const i = layout.internet
  rr(i.x, i.y, i.w, i.h, i.h / 2); g.fillStyle = c.tx; g.fill()
  g.font = `600 13px ${font}`
  text(ko.cloudInternet, i.x + (i.w - g.measureText(ko.cloudInternet).width) / 2, i.y + (i.h - 13) / 2, 13, c.bg, 600)
  for (const b of layout.boxes) {
    if (b.group) for (const d of [6, 3]) { rr(b.x + d, b.y + d, b.w, b.h, 6); g.fillStyle = c.bg; g.fill(); g.strokeStyle = c.bd2; g.stroke() }
    rr(b.x, b.y, b.w, b.h, 6); g.fillStyle = c.bg; g.fill()
    g.setLineDash(b.missing ? [4, 3] : []); g.strokeStyle = b.missing ? c.amber : c.bd2; g.stroke(); g.setLineDash([])
    text(boxName(b), b.x + 10, b.y + 7, 13, c.tx, 600, b.w - 20)
    const sub = `${b.exposed ? `${ko.cloudExposed} · ` : ''}${boxSub(b)}`
    text(sub, b.x + 10, b.y + 26, 12, b.missing ? c.amber : c.tx3, 400, b.w - 20)
  }
  for (const u of layout.bundles) {
    rr(u.x, u.y, u.w, u.h, u.h / 2); g.fillStyle = c.bg; g.fill(); g.strokeStyle = c.bd2; g.stroke()
    text(ko.cloudBundle(u.edges.length), u.x + 8, u.y + (u.h - 12) / 2, 12, c.tx2)
  }
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'))
}
