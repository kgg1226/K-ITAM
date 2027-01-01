'use client'

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { layoutCloudMap, type MapBox, type MapBundle, type MapLayout } from '@/core/domain/cloud/map-layout'
import type { CloudMapData } from '@/core/domain/cloud/map'
import { popLift, sidePlace } from '@/core/domain/pop-edge'
import { showDate } from '@/core/ui/date'
import { assetHref, networkMapHref } from '@/core/ui/links'
import { MoreMenu } from '@/core/ui/more-menu'
import { MAP_NOTE_MAX, mapNoteError } from '../rules'
import type { CloudMapViewDto } from '../dto'
import { ko } from '../locales/ko'
import { drawCloudMapPng } from './cloud-map-png'
import { boxName, boxSub } from './cloud-map-text'

type Pop = { kind: 'box'; key: string } | { kind: 'bundle'; index: number }

/** 자원 하나의 이름 · 보조 값(팝오버 줄) */
function resourceInfo(map: CloudMapData, id: string): { name: string; ip: string | null; groups: string[] } {
  const s = map.servers.find((x) => x.id === id)
  if (s) return { name: s.name ?? s.id, ip: s.privateIp, groups: s.groupIds }
  const l = map.lbs.find((x) => x.id === id)
  if (l) return { name: l.name ?? l.id, ip: null, groups: l.groupIds }
  const d = map.dbs.find((x) => x.id === id)
  return { name: d?.name ?? id, ip: null, groups: d?.groupIds ?? [] }
}

/** 화살표 키 — 그 방향에서 가장 가까운 상자(가로 · 세로 거리 중 옆 거리에 무게) */
function nextBox(boxes: readonly MapBox[], from: MapBox, key: string): MapBox | null {
  const cx = (b: MapBox) => b.x + b.w / 2
  const cy = (b: MapBox) => b.y + b.h / 2
  let best: MapBox | null = null
  let bestD = Infinity
  for (const b of boxes) {
    if (b === from) continue
    const dx = cx(b) - cx(from)
    const dy = cy(b) - cy(from)
    const ok = key === 'ArrowRight' ? dx > 1 : key === 'ArrowLeft' ? dx < -1 : key === 'ArrowDown' ? dy > 1 : dy < -1
    if (!ok) continue
    const d = key === 'ArrowRight' || key === 'ArrowLeft' ? Math.abs(dx) + Math.abs(dy) * 3 : Math.abs(dy) + Math.abs(dx) * 3
    if (d < bestD) { bestD = d; best = b }
  }
  return best
}

const pathOf = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')

/**
 * 네트워크 구성도 클라우드 탭(screens "클라우드 탭", 03-flows 43, 기준 그림 docs/design/mockup/cloud-map-1223 · 리뷰 R-294).
 * 그림은 받은 저장분과 화면 폭으로 `layoutCloudMap` 이 계산한다 — 같은 폭이면 늘 같은 그림. 상자를 누르면 그 상자의 화살표와 이어진
 * 상자만 진하게 하고 옆에 목록(자산 상세 링크)을 띄운다. 화살표 키로 상자 사이를 옮겨 간다. 팝오버는 ⋯ 메뉴와 같은 꼴(바깥 · Esc 로 닫고
 * 초점을 상자로 돌린다) — popover 속성은 이 저장소의 지원 범위 밖이라 쓰지 않는다.
 */
export function CloudMap({ view, tabs, locale }: { view: CloudMapViewDto; tabs: ReactNode; locale: string }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [allVpcs, setAllVpcs] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [pop, setPop] = useState<Pop | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const id = useId()
  const saveRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const ledger = useMemo(() => new Map(view.ledger), [view.ledger])
  const exposed = useMemo(() => new Set(view.exposed), [view.exposed])
  const layout: MapLayout | null = useMemo(
    () => (view.map && width > 0 ? layoutCloudMap({ map: view.map, ledger, exposed, width, allVpcs }) : null),
    [view.map, ledger, exposed, width, allVpcs],
  )

  // Esc · 바깥을 누르면 팝오버를 닫는다 — 초점이 팝오버 안이면 연 상자로 돌린다(WCAG 2.4.3)
  useEffect(() => {
    if (!pop) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setPop(null)
      const k = pop.kind === 'box' ? pop.key : null
      if (k) wrap.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)?.focus()
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('.cmap__pop') && !t.closest('.cmap__box') && !t.closest('.cmap__bundle')) { setPop(null); setSelected(null) }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [pop])

  const stamp = view.collectedAt ? showDate(view.collectedAt) : ''
  const denied = view.failed?.reason === 'AUTH'
  const missing = layout?.counts.missing ?? 0

  // 선택한 상자와 이어진 것
  const linked = useMemo(() => {
    if (!layout || !selected) return null
    const boxes = new Set([selected])
    const arrows = new Set<number>()
    layout.arrows.forEach((a, i) => {
      if (a.from === selected || a.to === selected) { arrows.add(i); boxes.add(a.from); boxes.add(a.to) }
    })
    return { boxes, arrows }
  }, [layout, selected])

  function onBoxKey(e: KeyboardEvent<HTMLButtonElement>, b: MapBox) {
    if (!layout || !e.key.startsWith('Arrow')) return
    const n = nextBox(layout.boxes, b, e.key)
    if (!n) return
    e.preventDefault()
    setFocusKey(n.key)
    wrap.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(n.key)}"]`)?.focus()
  }

  const rovingKey = focusKey ?? layout?.boxes[0]?.key ?? null

  return (
    <section className="cmap">
      <div className="cmap__tabrow">
        {tabs}
        {view.collectedAt && !denied && (
          <div className="cmap__tools">
            <span className="tag" title={ko.cloudAutoTitle(stamp)}>{ko.cloudAuto}</span>
            {missing > 0 && <span className="tag">{ko.cloudMissingTag(missing)}</span>}
            <MoreMenu items={[{ label: ko.cloudSave, onSelect: () => saveRef.current?.showModal(), disabled: !layout }]} />
          </div>
        )}
      </div>
      <div className="card cmap__card">
        {denied ? (
          <p className="cmap__warn" title={ko.cloudDeniedTitle}>{ko.cloudDenied}</p>
        ) : !view.map || !view.collectedAt ? (
          <p className="empty">{ko.cloudEmpty}</p>
        ) : (
          <>
            {/* 좁은 화면에서는 `·` 위치에서만 줄바꿈하고 항목 이름과 숫자는 나누지 않는다(screens asset-map "머리 줄", 리뷰 R-404) */}
            {layout && (
              <p className="cmap__sum">
                {ko.cloudSum(layout.counts, stamp).split(' · ').map((part, i) => (
                  <Fragment key={i}>{i > 0 && ' · '}<span className="cmap__sumitem">{part}</span></Fragment>
                ))}
              </p>
            )}
            {view.failed && <p className="cmap__warn">{ko.cloudFailed(stamp)}</p>}
            <div className="cmap__stage">
            <div className="cmap__scroll" ref={wrap}>
              {layout && (
                <div className="cmap__dia" style={{ width: layout.width, height: layout.height }} role="group" aria-label={ko.cloudPicture}>
                  <svg className="cmap__svg" width={layout.width} height={layout.height} aria-hidden="true" focusable="false">
                    <defs>
                      <marker id={`${id}-h`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M0 0 L8 4 L0 8 z" className="cmap__head" />
                      </marker>
                      <marker id={`${id}-hh`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M0 0 L8 4 L0 8 z" className="cmap__head cmap__head--hi" />
                      </marker>
                    </defs>
                    {layout.vpcs.map((v) => <rect key={v.id} className="cmap__vpc" x={v.x} y={v.y} width={v.w} height={v.h} rx={8} />)}
                    {layout.vpcs.flatMap((v) => v.bands).map((b) => (
                      <rect key={b.subnetId} className={b.public ? 'cmap__band cmap__band--pub' : 'cmap__band'} x={b.x} y={b.y} width={b.w} height={b.h} rx={6} />
                    ))}
                    {layout.peers.map((p) => <line key={`${p.a}-${p.b}`} className="cmap__peer" x1={p.x} x2={p.x} y1={p.y1} y2={p.y2} />)}
                    {layout.arrows.map((a, i) => {
                      const hi = linked?.arrows.has(i)
                      const cls = linked ? (hi ? 'cmap__edge is-hi' : 'cmap__edge is-lo') : 'cmap__edge'
                      return (
                        <path key={`${a.from}>${a.to}`} className={cls} d={pathOf(a.points)} markerEnd={`url(#${id}-${hi ? 'hh' : 'h'})`}>
                          <title>{ko.cloudPorts(a.ports)}</title>
                        </path>
                      )
                    })}
                  </svg>
                  {layout.vpcs.map((v) => (
                    <div key={v.id} className="cmap__vpchead" style={{ left: v.x + 12, top: v.y + 9 }}>
                      {v.name ?? v.id}
                      {v.cidr && <span className="cmap__mono">{v.cidr}</span>}
                      <span>{ko.cloudVpcServers(v.servers)}</span>
                    </div>
                  ))}
                  {layout.vpcs.flatMap((v) => v.bands).map((b) => (
                    <div key={b.subnetId} className="cmap__bandhead" style={{ left: b.x + 10, top: b.y + 5 }} title={b.name ? `${b.name} · ${b.subnetId}` : b.subnetId}>
                      <b>{ko.cloudBand(b.public, b.az?.slice(-1) ?? null)}</b>
                      {b.cidr && <> · <span className="cmap__mono">{b.cidr}</span></>}
                    </div>
                  ))}
                  {layout.peers.map((p) => (
                    <div key={`l-${p.a}-${p.b}`} className="cmap__peerlabel" style={{ left: p.x + 6, top: (p.y1 + p.y2) / 2 - 8 }}>{ko.cloudPeering}</div>
                  ))}
                  <div className="cmap__inet" style={{ left: layout.internet.x, top: layout.internet.y, width: layout.internet.w, height: layout.internet.h }}>
                    {ko.cloudInternet}
                  </div>
                  {layout.boxes.map((b) => {
                    const on = selected === b.key
                    const dim = linked && !linked.boxes.has(b.key)
                    const cls = ['cmap__box', b.group && 'is-group', b.missing && 'is-missing', on && 'is-on', dim && 'is-dim'].filter(Boolean).join(' ')
                    return (
                      <button
                        key={b.key} type="button" data-key={b.key} className={cls}
                        style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                        title={b.ids.length === 1 ? b.ids[0] : b.ids.map((id) => resourceInfo(view.map!, id).name).join(', ')}
                        tabIndex={b.key === rovingKey ? 0 : -1}
                        aria-expanded={pop?.kind === 'box' && pop.key === b.key}
                        onFocus={() => setFocusKey(b.key)}
                        onKeyDown={(e) => onBoxKey(e, b)}
                        onClick={() => {
                          const again = selected === b.key
                          setSelected(again ? null : b.key)
                          setPop(again ? null : { kind: 'box', key: b.key })
                        }}
                      >
                        <span className="cmap__name">{boxName(b)}</span>
                        <span className="cmap__boxsub">
                          {b.exposed && <span className="tag cmap__tag">{ko.cloudExposed}</span>}
                          {boxSub(b)}
                        </span>
                      </button>
                    )
                  })}
                  {layout.bundles.map((u, i) => (
                    <button
                      key={`u-${i}`} type="button" data-bundle={i} className="cmap__bundle" style={{ left: u.x, top: u.y, width: u.w, height: u.h }}
                      aria-expanded={pop?.kind === 'bundle' && pop.index === i}
                      onClick={() => setPop(pop?.kind === 'bundle' && pop.index === i ? null : { kind: 'bundle', index: i })}
                    >
                      {ko.cloudBundle(u.edges.length)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {/* 목록 상자는 가로 스크롤 상자 밖에 그린다 — 안에 두면 세로로 넘친 줄까지 잘린다(리뷰 R-404) */}
            {pop && layout && view.map && <PopPanel pop={pop} layout={layout} map={view.map} ledger={ledger} locale={locale} scroller={wrap} />}
            </div>
            {layout && layout.hiddenVpcs > 0 && !allVpcs && (
              <button type="button" className="btn btn--sm cmap__more" onClick={() => setAllVpcs(true)}>{ko.cloudVpcMore(layout.hiddenVpcs)}</button>
            )}
            <div className="cmap__legend">
              <span>{ko.cloudLegendArrow}</span>
              <span>{ko.cloudLegendGroup}</span>
              <span>{ko.cloudLegendMissing}</span>
            </div>
            {view.unplaced.length > 0 && (
              <details className="cmap__unplaced">
                <summary>{ko.cloudUnplaced(view.unplaced.length)}</summary>
                <div className="table-scroll">
                  <table>
                    <thead><tr><th scope="col">{ko.cloudColId}</th><th scope="col">{ko.cloudColType}</th><th scope="col">{ko.cloudColReason}</th></tr></thead>
                    <tbody>
                      {view.unplaced.map((u) => (
                        <tr key={u.id}><td className="cmap__mono">{u.id}</td><td className="cmap__mono">{u.type}</td><td>{ko.cloudUnplacedReason[u.reason] ?? u.reason}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </>
        )}
      </div>
      {layout && view.collectedAt && <SaveDialog dialog={saveRef} layout={layout} day={showDate(view.collectedAt, { time: false })} locale={locale} />}
    </section>
  )
}

/**
 * 상자 · 연결 목록 팝오버(screens asset-map "목록 상자", 리뷰 R-404) — 클릭한 상자의 오른쪽 → 왼쪽 → 바로 아래(좌우 16px 여백을 뺀 전체 폭).
 * 화면 좌표로 놓을 곳을 정하고(`sidePlace`) 그림 칸(`.cmap__stage`) 기준으로 옮겨 적는다. 페이지 끝이라 아래 공간이 부족할 때만 그만큼 위로
 * 올린다(`popLift`). 그림을 옆으로 스크롤하거나 화면 폭이 바뀌면 다시 잰다.
 */
function PopPanel({ pop, layout, map, ledger, locale, scroller }: {
  pop: Pop; layout: MapLayout; map: CloudMapData; ledger: ReadonlyMap<string, string>; locale: string; scroller: RefObject<HTMLDivElement | null>
}) {
  const W = 260
  const self = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const wrap = scroller.current
    const stage = self.current?.offsetParent
    if (!wrap || !stage) return
    const sel = pop.kind === 'box' ? `[data-key="${CSS.escape(pop.key)}"]` : `[data-bundle="${pop.index}"]`
    const place = () => {
      const box = self.current
      const a = wrap.querySelector<HTMLElement>(sel)?.getBoundingClientRect()
      if (!a || !box) return
      const root = document.documentElement
      const s = stage.getBoundingClientRect()
      const p = sidePlace(a, W, root.clientWidth)
      const width = p.side === 'below' ? p.width : W
      // 페이지 끝 — 상자를 빼고 잰 문서 높이(상자가 아래로 나가면 문서가 늘어나므로). 높이는 놓을 폭으로 맞춘 뒤 잰다
      box.style.display = 'none'
      const pageBottom = root.scrollHeight
      box.style.display = ''
      box.style.width = `${width}px`
      const height = box.offsetHeight
      const y = window.scrollY
      const want = p.side === 'below' ? a.bottom + y + 8 : Math.max(s.top + y, a.top + y - 8)
      const top = popLift(want, height, pageBottom) - (s.top + y)
      setAt({ left: p.left - s.left, top, width })
    }
    place()
    wrap.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    return () => { wrap.removeEventListener('scroll', place); window.removeEventListener('resize', place) }
  }, [pop, scroller, layout])
  let title: string
  let rows: ReactNode
  let foot: string | null = null
  if (pop.kind === 'box') {
    const b = layout.boxes.find((x) => x.key === pop.key)
    if (!b) return null
    title = boxName(b)
    rows = b.ids.map((rid) => {
      const r = resourceInfo(map, rid)
      const asset = ledger.get(rid)
      return (
        <li key={rid} className="cmap__poprow">
          {asset ? <Link href={assetHref(locale, asset)}>{r.name}</Link> : <span>{r.name}</span>}
          <span className="cmap__mono" title={r.groups.join(', ')}>{r.ip ?? rid}</span>
          {!asset && <span className="cmap__popmiss">{ko.cloudMissing}</span>}
        </li>
      )
    })
    // 묶음 · "외 n개" 맨 아래 한 줄 — 묶은 이유(같은 보안 그룹)를 보인다(13-352 ①). 줄마다 넣지 않는다
    if (b.ids.length > 1) {
      const gids = [...new Set(b.ids.flatMap((rid) => resourceInfo(map, rid).groups))]
      if (gids.length) foot = ko.cloudGroupsLine(gids.map((g) => map.groups.find((x) => x.id === g)?.name ?? g))
    }
  } else {
    const u: MapBundle | undefined = layout.bundles[pop.index]
    if (!u) return null
    title = ko.cloudBundle(u.edges.length)
    const nameOf = (k: string) => {
      const b = layout.boxes.find((x) => x.key === k)
      return b ? boxName(b) : k === 'internet' ? ko.cloudInternet : k
    }
    rows = u.edges.map((e) => (
      <li key={`${e.from}>${e.to}`} className="cmap__poprow">
        <span>{nameOf(e.from)} → {nameOf(e.to)}</span>
        <span>{ko.cloudPorts(e.ports)}</span>
      </li>
    ))
  }
  return (
    <div ref={self} className="cmap__pop" role="dialog" aria-label={title} style={at ?? { visibility: 'hidden', left: 0, top: 0, width: W }}>
      <p className="cmap__poptitle">{title}</p>
      <ul>{rows}</ul>
      {foot && <p className="cmap__popfoot">{foot}</p>}
    </div>
  )
}

/** ⋯ [판으로 저장] — 지금 그림을 PNG 로 만들어 파일 판 새 판으로 올린다(03-flows 43 "판으로 저장"). 올리기는 파일 판과 같은 API 다 */
function SaveDialog({ dialog, layout, day, locale }: {
  dialog: React.RefObject<HTMLDialogElement | null>; layout: MapLayout; day: string; locale: string
}) {
  const router = useRouter()
  const id = useId()
  const [note, setNote] = useState(ko.cloudSaveNote(day))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const bad = mapNoteError(note)
    if (bad) { setError(bad === 'required' ? ko.mapNoteRequired : ko.mapNoteTooLong); return }
    setBusy(true); setError('')
    const blob = await drawCloudMapPng(layout, document.documentElement).catch(() => null)
    if (!blob) { setBusy(false); setError(ko.cloudSaveFailed); return }
    const form = new FormData()
    form.set('file', new File([blob], `cloud-map-${day.replaceAll('/', '')}.png`, { type: 'image/png' }))
    form.set('note', note)
    const res = await fetch('/api/network-map', { method: 'POST', body: form }).catch(() => null)
    setBusy(false)
    if (!res || !res.ok) {
      const j = res ? await res.json().catch(() => ({})) : {}
      setError((j as { message?: string }).message ?? ko.mapFailed)
      return
    }
    dialog.current?.close()
    router.push(networkMapHref(locale))
    router.refresh()
  }

  return (
    <dialog ref={dialog} className="log-review__dialog" aria-labelledby={`${id}-dlg`} onClose={() => { setError(''); setNote(ko.cloudSaveNote(day)) }}>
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
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.cloudSaveSubmit}</button>
        </div>
      </form>
    </dialog>
  )
}

