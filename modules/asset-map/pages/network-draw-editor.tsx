'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { networkMapHref } from '@/core/ui/links'
import { LeaveGuard } from '@/core/ui/leave-guard'
import { PageHead } from '@/core/ui/page-head'
import {
  DRAW_KINDS, DRAW_LIMIT, GRID, NODE_H, NODE_W, ZONE_MIN_H, ZONE_MIN_W, extentOf, freeSpot, linkPath, nodesInZone, snap, templateOf,
  type DrawAsset, type DrawKind, type DrawNode, type DrawZone, type Drawing, type TemplateKey,
} from '../drawing'
import { MAP_NOTE_MAX, mapNoteError } from '../rules'
import type { NetworkDrawDto } from '../dto'
import { ko } from '../locales/ko'
import { DRAW_ICONS } from './network-draw-icons'
import { drawNetworkPng } from './network-draw-png'

type Sel = { type: 'node' | 'zone' | 'link'; id: string } | null
type Drag =
  | { mode: 'node'; id: string; dx: number; dy: number; before: Drawing; moved?: boolean }
  | { mode: 'zone'; id: string; dx: number; dy: number; before: Drawing; inside: string[]; moved?: boolean }
  | { mode: 'size'; id: string; before: Drawing; moved?: boolean }
  | { mode: 'link'; id: string }
type NewItem = { kind: DrawKind; asset?: DrawAsset } | { zone: true }

const TEMPLATES: TemplateKey[] = ['office', 'server', 'cloud']
/** 자산이 이보다 많으면 목록 위에 검색 칸을 둔다 */
const FIND_FROM = 8
/** 서버 검색을 부르기 전 입력이 멈추기를 기다리는 시간(ms) — 후보가 상한을 넘을 때만(리뷰 R-328) */
const FIND_WAIT = 250
const newId = () => crypto.randomUUID().slice(0, 13)
const pathD = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')

function Icon({ kind }: { kind: DrawKind }) {
  return (
    <svg className="ndraw__icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d={DRAW_ICONS[kind]} /></svg>
  )
}

/** 기본 배치의 작은 그림 — 실제로 놓일 배치를 그대로 줄여 보인다 */
function Preview({ d }: { d: Drawing }) {
  const at = new Map(d.nodes.map((n) => [n.id, n]))
  const e = extentOf(d)
  return (
    <svg className="ndraw__mini" viewBox={`-4 0 ${e.w + 12} ${Math.max(e.h, 384) + 8}`} aria-hidden="true" focusable="false">
      {d.zones.map((z) => <rect key={z.id} className="ndraw__minizone" x={z.x} y={z.y} width={z.w} height={z.h} rx={12} />)}
      {d.links.map((l) => <path key={l.id} className="ndraw__miniline" d={pathD(linkPath(at.get(l.from)!, at.get(l.to)!))} />)}
      {d.nodes.map((n) => <rect key={n.id} className="ndraw__minibox" x={n.x} y={n.y} width={NODE_W} height={NODE_H} rx={8} />)}
    </svg>
  )
}

/**
 * 구성도 그리기(screens "구성도 그리기", 03-flows 48). 왼쪽에서 장비 · 등록된 자산을 선택하거나 끌어 놓고, 장비 오른쪽 점을 끌어 다른
 * 장비에 연결한다. 포인터를 끌지 않는 방법도 모두 있다 — 선택하면 빈 자리에 놓이고, 위 줄의 [연결] 을 누른 뒤 상대 장비를 선택하고,
 * 화살표 키로 옮긴다(WCAG 2.5.7). 라이브러리 없이 SVG 와 포인터 이벤트로 그린다.
 */
export function NetworkDrawEditor({ view, locale, day }: { view: NetworkDrawDto; locale: string; day: string }) {
  const [doc, setDoc] = useState<Drawing>(view.drawing)
  const [past, setPast] = useState<Drawing[]>([])
  const [future, setFuture] = useState<Drawing[]>([])
  const [sel, setSel] = useState<Sel>(null)
  const [linking, setLinking] = useState<string | null>(null)
  const [line, setLine] = useState<{ from: string; x: number; y: number } | null>(null)
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const drag = useRef<Drag | null>(null)
  const pick = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const typing = useRef<Drawing | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [saved, setSaved] = useState(false)
  const [find, setFind] = useState('')
  /** 후보가 상한을 넘을 때 서버에서 찾은 자산과 그 검색어 — 검색어가 지금과 같을 때만 쓴다 */
  const [found, setFound] = useState<{ q: string; assets: DrawAsset[] } | null>(null)
  /** 화면 읽기 프로그램에 알리는 마지막 조작 */
  const [said, setSaid] = useState('')

  const at = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc.nodes])
  const assetOf = useMemo(() => new Map(view.assets.map((a) => [a.id, a])), [view.assets])
  const placed = useMemo(() => new Set(doc.nodes.flatMap((n) => (n.assetId ? [n.assetId] : []))), [doc.nodes])
  const onList = useMemo(() => view.assets.filter((a) => !a.disposed), [view.assets])
  const q = find.trim().toLowerCase()
  const shown = view.more && q && found?.q === q ? found.assets : onList.filter((a) => `${a.name} ${a.assetNo}`.toLowerCase().includes(q))

  // 후보가 상한을 넘으면 검색을 서버에서 한다 — 처음 받은 목록 밖의 자산도 찾게(리뷰 R-328). 늦게 온 응답은 버린다
  useEffect(() => {
    if (!view.more || !q) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      fetch(`/api/network-map/draw-assets?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() as Promise<{ assets: DrawAsset[] }> : null))
        .then((b) => { if (b) setFound({ q, assets: b.assets }) })
        .catch(() => {})
    }, FIND_WAIT)
    return () => { clearTimeout(t); ctl.abort() }
  }, [view.more, q])
  const dirty = past.length > 0

  const keep = useCallback((before: Drawing) => { setPast((p) => [...p.slice(-99), before]); setFuture([]) }, [])
  const commit = useCallback((next: Drawing) => { keep(doc); setDoc(next) }, [doc, keep])

  function undo() {
    const prev = past.at(-1)
    if (!prev) return
    setPast(past.slice(0, -1)); setFuture([doc, ...future]); setDoc(prev); setSel(null); setLinking(null)
  }
  function redo() {
    const next = future[0]
    if (!next) return
    setFuture(future.slice(1)); setPast([...past, doc]); setDoc(next); setSel(null); setLinking(null)
  }

  /** 선택 — 이름을 적다가 다른 것을 선택하면 적던 값을 실행 취소 한 단계로 남긴다(칸이 사라지면 blur 가 오지 않는다) */
  function select(next: Sel) {
    if (typing.current && typing.current !== doc) keep(typing.current)
    typing.current = null
    setSel(next)
  }

  /** 화면 좌표 → 그림 좌표 */
  const point = (e: { clientX: number; clientY: number }) => {
    const r = sheet.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // ── 넣기 ─────────────────────────────────────────

  function add(item: NewItem, where?: { x: number; y: number }) {
    if ('zone' in item) {
      if (doc.zones.length >= DRAW_LIMIT.zones) return
      const box = sheet.current?.parentElement
      const z: DrawZone = {
        id: newId(), x: snap(where?.x ?? (box?.scrollLeft ?? 0) + 24), y: snap(where?.y ?? (box?.scrollTop ?? 0) + 24), w: 232, h: 184, name: ko.drawZone,
      }
      commit({ ...doc, zones: [...doc.zones, z] })
      setSel({ type: 'zone', id: z.id })
      return
    }
    if (doc.nodes.length >= DRAW_LIMIT.nodes) return
    const want = where ? { x: snap(where.x - NODE_W / 2), y: snap(where.y - NODE_H / 2) } : freeSpot(doc, { x: 24, y: 24 })
    const n: DrawNode = {
      id: newId(), kind: item.kind, ...want, name: item.asset?.name ?? ko.drawKind[item.kind]!, sub: item.asset?.assetNo ?? '', assetId: item.asset?.id ?? null,
    }
    commit({ ...doc, nodes: [...doc.nodes, n] })
    setSaid(ko.drawSaid(n.name, ko.drawAdded))
    setSel({ type: 'node', id: n.id })
  }

  /** 왼쪽 목록의 한 줄 — 끌면 놓은 자리에, 누르기만 하면 빈 자리에 넣는다 */
  const pickProps = (item: NewItem, label: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return
      pick.current = { x: e.clientX, y: e.clientY, moved: false }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const p = pick.current
      if (!p) return
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return
      p.moved = true
      setGhost({ x: e.clientX, y: e.clientY, label })
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const p = pick.current
      pick.current = null
      setGhost(null)
      if (!p?.moved) return
      const box = sheet.current!.parentElement!.getBoundingClientRect()
      if (e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) add(item, point(e))
      // 끈 뒤에 이어지는 click 은 넣기가 아니다
      e.currentTarget.dataset.dragged = '1'
    },
    onPointerCancel: () => { pick.current = null; setGhost(null) },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (e.currentTarget.dataset.dragged) { delete e.currentTarget.dataset.dragged; return }
      add(item)
    },
  })

  // ── 옮기기 · 연결 ─────────────────────────────────

  function toggleLink(from: string, to: string) {
    setLinking(null); setLine(null)
    if (from === to) return
    const same = doc.links.find((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from))
    if (same) { setSel({ type: 'link', id: same.id }); return }
    if (doc.links.length >= DRAW_LIMIT.links) return
    commit({ ...doc, links: [...doc.links, { id: newId(), from, to }] })
    setSaid(linkLabel({ from, to }))
  }

  function down(e: PointerEvent<HTMLElement>, d: Drag) {
    if (e.button !== 0) return
    e.stopPropagation()
    drag.current = d
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function nodeDown(e: PointerEvent<HTMLButtonElement>, n: DrawNode) {
    if (linking && linking !== n.id) return
    const p = point(e)
    if ((e.target as HTMLElement).closest('[data-port]')) { down(e, { mode: 'link', id: n.id }); setLine({ from: n.id, ...p }); return }
    select({ type: 'node', id: n.id })
    down(e, { mode: 'node', id: n.id, dx: p.x - n.x, dy: p.y - n.y, before: doc })
  }

  function move(e: PointerEvent<HTMLElement>) {
    const g = drag.current
    if (!g || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const p = point(e)
    if (g.mode === 'link') { setLine({ from: g.id, ...p }); return }
    if (g.mode === 'node') {
      const x = snap(p.x - g.dx)
      const y = snap(p.y - g.dy)
      const n0 = g.before.nodes.find((n) => n.id === g.id)!
      if (!g.moved && x === n0.x && y === n0.y) return
      g.moved = true
      setDoc((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === g.id ? { ...n, x, y } : n)) }))
      return
    }
    const z0 = g.before.zones.find((z) => z.id === g.id)!
    if (g.mode === 'size') {
      const w = Math.max(ZONE_MIN_W, snap(p.x - z0.x))
      const h = Math.max(ZONE_MIN_H, snap(p.y - z0.y))
      if (!g.moved && w === z0.w && h === z0.h) return
      g.moved = true
      setDoc((d) => ({ ...d, zones: d.zones.map((z) => (z.id === g.id ? { ...z, w, h } : z)) }))
      return
    }
    const x = snap(p.x - g.dx)
    const y = snap(p.y - g.dy)
    if (!g.moved && x === z0.x && y === z0.y) return
    g.moved = true
    const inside = new Set(g.inside)
    setDoc({
      ...g.before,
      zones: g.before.zones.map((z) => (z.id === g.id ? { ...z, x, y } : z)),
      nodes: g.before.nodes.map((n) => (inside.has(n.id) ? { ...n, x: Math.max(0, n.x + x - z0.x), y: Math.max(0, n.y + y - z0.y) } : n)),
    })
  }

  function up(e: PointerEvent<HTMLElement>) {
    const g = drag.current
    drag.current = null
    if (!g) return
    if (g.mode === 'link') {
      setLine(null)
      const p = point(e)
      const to = doc.nodes.find((n) => p.x >= n.x && p.x <= n.x + NODE_W && p.y >= n.y && p.y <= n.y + NODE_H)
      if (to && to.id !== g.id) toggleLink(g.id, to.id)
      return
    }
    if (g.moved) keep(g.before)
  }

  /** 포인터를 놓치면(시스템 동작 · 전화 등) 끌기를 끝낸다 — up 이 먼저 끝냈으면 할 일이 없다 */
  function lost() {
    const g = drag.current
    drag.current = null
    if (!g) return
    if (g.mode === 'link') setLine(null)
    else if (g.moved) keep(g.before)
  }

  function remove() {
    if (!sel) return
    setSaid(ko.drawSaid(node?.name ?? zone?.name ?? (link ? linkLabel(link) : ''), ko.drawDelete))
    commit({
      nodes: sel.type === 'node' ? doc.nodes.filter((n) => n.id !== sel.id) : doc.nodes,
      zones: sel.type === 'zone' ? doc.zones.filter((z) => z.id !== sel.id) : doc.zones,
      links: doc.links.filter((l) => l.id !== sel.id && l.from !== sel.id && l.to !== sel.id),
    })
    setSel(null); setLinking(null)
  }

  const ARROW: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

  function onKey(e: KeyboardEvent<HTMLElement>) {
    const inField = (e.target as HTMLElement).closest('input, textarea')
    if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
    if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
    if (e.key === 'Escape' && (linking || sel)) { setLinking(null); if (!inField) setSel(null); return }
    if (inField || !sel || !(e.target as HTMLElement).closest('.ndraw__sheet')) return
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); return }
    const a = ARROW[e.key]
    if (!a || sel.type === 'link') return
    e.preventDefault()
    const by = (v: number, s: number) => Math.max(0, v + s * GRID * 2)
    setSaid(ko.drawSaid(node?.name ?? zone?.name ?? '', ko.drawMoved[e.key]!))
    if (sel.type === 'node') commit({ ...doc, nodes: doc.nodes.map((n) => (n.id === sel.id ? { ...n, x: by(n.x, a[0]), y: by(n.y, a[1]) } : n)) })
    else {
      const z = doc.zones.find((v) => v.id === sel.id)!
      const inside = new Set(nodesInZone(doc, z).map((n) => n.id))
      commit({
        ...doc,
        zones: doc.zones.map((v) => (v.id === sel.id ? { ...v, x: by(v.x, a[0]), y: by(v.y, a[1]) } : v)),
        nodes: doc.nodes.map((n) => (inside.has(n.id) ? { ...n, x: by(n.x, a[0]), y: by(n.y, a[1]) } : n)),
      })
    }
  }

  // ── 위 줄(선택한 것의 이름) ─────────────────────────

  const node = sel?.type === 'node' ? at.get(sel.id) : undefined
  const zone = sel?.type === 'zone' ? doc.zones.find((z) => z.id === sel.id) : undefined
  const link = sel?.type === 'link' ? doc.links.find((l) => l.id === sel.id) : undefined
  const linkLabel = (l: { from: string; to: string }) => ko.drawLinkName(at.get(l.from)?.name ?? '', at.get(l.to)?.name ?? '')
  const field = {
    onFocus: () => { typing.current = doc },
    onBlur: () => { if (typing.current && typing.current !== doc) keep(typing.current); typing.current = null },
  }
  const patchNode = (p: Partial<DrawNode>) => setDoc({ ...doc, nodes: doc.nodes.map((n) => (n.id === sel?.id ? { ...n, ...p } : n)) })
  const editName = () => requestAnimationFrame(() => { nameRef.current?.focus(); nameRef.current?.select() })

  const ext = extentOf(doc)
  const cls = (...v: (string | false | undefined)[]) => v.filter(Boolean).join(' ')

  return (
    <section className="ndraw" onKeyDown={onKey}>
      <PageHead
        title={ko.drawTitle}
        desc={view.from ? ko.drawFrom(view.from) : undefined}
        primary={(
          <>
            <Link className="btn" href={networkMapHref(locale)}>{ko.cancel}</Link>
            <button type="button" className="btn btn--primary" aria-haspopup="dialog" disabled={doc.nodes.length === 0} title={doc.nodes.length === 0 ? ko.drawEmpty : undefined} onClick={() => dialog.current?.showModal()}>
              {ko.drawSave}
            </button>
          </>
        )}
      />
      <div className="ndraw__body">
        <aside className="ndraw__side">
          <h2>{ko.drawTools}</h2>
          <div className="ndraw__tools">
            {DRAW_KINDS.map((k) => (
              <button key={k} type="button" className="ndraw__tool" {...pickProps({ kind: k }, ko.drawKind[k]!)}><Icon kind={k} />{ko.drawKind[k]}</button>
            ))}
            <button type="button" className="ndraw__tool ndraw__tool--zone" {...pickProps({ zone: true }, ko.drawZone)}><i aria-hidden="true" />{ko.drawZone}</button>
          </div>
          <h2>{ko.drawAssets}</h2>
          {onList.length > FIND_FROM && (
            <input type="search" className="ndraw__find" aria-label={ko.drawFind} placeholder={ko.drawFind} value={find} onChange={(e) => setFind(e.target.value)} />
          )}
          {onList.length === 0 ? <p className="ndraw__none">{ko.drawAssetsNone}</p> : (
            <ul className="ndraw__assets">
              {shown.map((a) => (
                <li key={a.id}>
                  <button type="button" className="ndraw__asset" disabled={placed.has(a.id)} {...pickProps({ kind: a.kind, asset: a }, a.name)}>
                    <Icon kind={a.kind} />
                    <span><b title={a.name}>{a.name}</b><small>{placed.has(a.id) ? ko.drawPlaced : a.assetNo}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="ndraw__main">
          <div className="ndraw__bar">
            <button type="button" className="btn btn--sm" disabled={past.length === 0} onClick={undo}>{ko.drawUndo}</button>
            <button type="button" className="btn btn--sm" disabled={future.length === 0} onClick={redo}>{ko.drawRedo}</button>
            <span className="ndraw__sep" aria-hidden="true" />
            {node ? (
              <>
                <input ref={nameRef} className="ndraw__name" aria-label={ko.drawName} value={node.name} maxLength={DRAW_LIMIT.name} {...field} onChange={(e) => patchNode({ name: e.target.value })} />
                <input className="ndraw__sub" aria-label={ko.drawSub} placeholder={ko.drawSub} value={node.sub} maxLength={DRAW_LIMIT.name} {...field} onChange={(e) => patchNode({ sub: e.target.value })} />
                <button type="button" className={cls('btn btn--sm', linking === node.id && 'is-on')} aria-pressed={linking === node.id} onClick={() => setLinking(linking === node.id ? null : node.id)}>{ko.drawLink}</button>
                <button type="button" className="btn btn--sm btn--danger" onClick={remove}>{ko.drawDelete}</button>
              </>
            ) : zone ? (
              <>
                <input ref={nameRef} className="ndraw__name" aria-label={ko.drawName} value={zone.name} maxLength={DRAW_LIMIT.name} {...field}
                  onChange={(e) => setDoc({ ...doc, zones: doc.zones.map((z) => (z.id === zone.id ? { ...z, name: e.target.value } : z)) })} />
                <button type="button" className="btn btn--sm btn--danger" onClick={remove}>{ko.drawDelete}</button>
              </>
            ) : link ? (
              <>
                <span className="ndraw__count">{linkLabel(link)}</span>
                <button type="button" className="btn btn--sm btn--danger" onClick={remove}>{ko.drawDelete}</button>
              </>
            ) : <span className="ndraw__count tnum">{ko.drawCount(doc.nodes.length, doc.links.length, doc.zones.length)}</span>}
            <span className="ndraw__hint" role="status">{linking ? ko.drawLinkPick : ''}</span>
            <span className="sr-only" role="status">{said}</span>
          </div>

          <div className="ndraw__canvas" role="group" aria-label={ko.drawCanvas}>
            <div
              ref={sheet} className={cls('ndraw__sheet', !!linking && 'is-linking')} style={{ width: `max(100%, ${ext.w + 16}px)`, height: `max(100%, ${ext.h + 16}px)` }}
              onPointerDown={(e) => { if (e.target === e.currentTarget) { select(null); setLinking(null) } }}
            >
              {doc.zones.map((z) => (
                <div key={z.id} className={cls('ndraw__zone', sel?.id === z.id && 'is-on')} style={{ left: z.x, top: z.y, width: z.w, height: z.h }}>
                  <button
                    type="button" className="ndraw__zonehead" onFocus={() => setSel({ type: 'zone', id: z.id })} onDoubleClick={editName}
                    onPointerDown={(e) => { const p = point(e); select({ type: 'zone', id: z.id }); down(e, { mode: 'zone', id: z.id, dx: p.x - z.x, dy: p.y - z.y, before: doc, inside: nodesInZone(doc, z).map((n) => n.id) }) }}
                    onPointerMove={move} onPointerUp={up} onLostPointerCapture={lost}
                  >
                    {z.name || ko.drawZone}
                  </button>
                  <span className="ndraw__grip" title={ko.drawResize} onPointerDown={(e) => { select({ type: 'zone', id: z.id }); down(e, { mode: 'size', id: z.id, before: doc }) }} onPointerMove={move} onPointerUp={up} onLostPointerCapture={lost} />
                </div>
              ))}
              <svg className="ndraw__lines">
                {doc.links.map((l) => {
                  const a = at.get(l.from)
                  const b = at.get(l.to)
                  if (!a || !b) return null
                  const d = pathD(linkPath(a, b))
                  return (
                    <g key={l.id} className={cls('ndraw__link', sel?.id === l.id && 'is-on')} tabIndex={0} role="button" aria-label={linkLabel(l)}
                      onFocus={() => setSel({ type: 'link', id: l.id })} onPointerDown={(e) => { e.stopPropagation(); select({ type: 'link', id: l.id }) }}>
                      <path className="ndraw__hit" d={d} /><path className="ndraw__line" d={d} />
                    </g>
                  )
                })}
                {line && at.get(line.from) && (
                  <path className="ndraw__line ndraw__line--new" d={`M${at.get(line.from)!.x + NODE_W} ${at.get(line.from)!.y + NODE_H / 2} L${line.x} ${line.y}`} />
                )}
              </svg>
              {doc.nodes.map((n) => {
                const gone = !!n.assetId && !!assetOf.get(n.assetId)?.disposed
                return (
                  <button
                    key={n.id} type="button" className={cls('ndraw__node', sel?.id === n.id && 'is-on', linking === n.id && 'is-from', gone && 'is-gone')}
                    style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }} aria-pressed={sel?.id === n.id}
                    onFocus={() => { if (!linking) setSel({ type: 'node', id: n.id }) }}
                    onPointerDown={(e) => nodeDown(e, n)} onPointerMove={move} onPointerUp={up} onLostPointerCapture={lost} onDoubleClick={editName}
                    onClick={() => { if (linking && linking !== n.id) toggleLink(linking, n.id) }}
                  >
                    <Icon kind={n.kind} />
                    <span className="ndraw__label">
                      <span className="sr-only">{ko.drawKind[n.kind]} </span>
                      <b>{n.name}</b>
                      {(n.sub || gone) && <small>{gone && <em>{ko.drawDisposed}</em>}{n.sub}</small>}
                    </span>
                    <span className="ndraw__port" data-port="" aria-hidden="true" />
                  </button>
                )
              })}
              {doc.nodes.length === 0 && doc.zones.length === 0 && (
                <div className="ndraw__start">
                  <h2>{ko.drawStart}</h2>
                  <div className="ndraw__cards">
                    {TEMPLATES.map((k) => {
                      let i = 0
                      const names = { node: ko.drawKind as Record<DrawKind, string>, zone: ko.drawZoneName }
                      return (
                        <button key={k} type="button" className="ndraw__card" onClick={() => commit(templateOf(k, view.assets, names, newId))}>
                          <Preview d={templateOf(k, view.assets, names, () => `p${i++}`)} />
                          <b>{ko.drawTemplate[k]}</b>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {ghost && <div className="ndraw__ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">{ghost.label}</div>}
      <SaveDialog dialog={dialog} doc={doc} from={view.from} day={day} locale={locale} onSaved={() => setSaved(true)} />
      <LeaveGuard active={dirty && !saved} body={ko.drawLeave} />
    </section>
  )
}

/** [저장] — 지금 그림을 PNG 로 만들어 그림 값과 함께 새 버전으로 올린다(03-flows 48 "저장"). 업로드와 같은 api 다 */
function SaveDialog({ dialog, doc, from, day, locale, onSaved }: {
  dialog: React.RefObject<HTMLDialogElement | null>; doc: Drawing; from: number | null; day: string; locale: string; onSaved: () => void
}) {
  const router = useRouter()
  const id = useId()
  const [note, setNote] = useState(from ? ko.drawNoteFrom(from, day) : ko.drawNote(day))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const bad = mapNoteError(note)
    if (bad) { setError(bad === 'required' ? ko.mapNoteRequired : ko.mapNoteTooLong); return }
    setBusy(true); setError('')
    const blob = await drawNetworkPng(doc, document.documentElement).catch(() => null)
    if (!blob) { setBusy(false); setError(ko.drawFailed); return }
    const form = new FormData()
    form.set('file', new File([blob], `network-map-${day.replaceAll('/', '')}.png`, { type: 'image/png' }))
    form.set('note', note)
    form.set('drawing', JSON.stringify(doc))
    const res = await fetch('/api/network-map', { method: 'POST', body: form }).catch(() => null)
    if (!res || !res.ok) {
      setBusy(false)
      const j = res ? await res.json().catch(() => ({})) : {}
      setError((j as { message?: string }).message ?? ko.drawFailed)
      return
    }
    onSaved()
    dialog.current?.close()
    router.push(networkMapHref(locale))
    router.refresh()
  }

  return (
    <dialog ref={dialog} className="log-review__dialog" aria-labelledby={`${id}-dlg`} onClose={() => setError('')}>
      <h2 id={`${id}-dlg`} className="log-review__dialog-title">{ko.cloudSave}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        <label className="log-review__field" htmlFor={`${id}-note`}>
          {ko.mapFieldNote}
          <textarea
            id={`${id}-note`} name="note" rows={2} maxLength={MAP_NOTE_MAX} value={note} required
            aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
            onChange={(e) => { setNote(e.target.value); if (error) setError('') }}
          />
        </label>
        {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>{ko.cancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.drawSave}</button>
        </div>
      </form>
    </dialog>
  )
}
