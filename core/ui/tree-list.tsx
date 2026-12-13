'use client'

import Link from 'next/link'
import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { common } from '@/core/locales/ko'

/** 나무 목록의 한 줄. `values` 는 칸 머리(`columns`) 차례의 값 글자다. */
export type TreeNode = {
  id: string
  name: string
  href: string
  values: { text: string; zero?: boolean }[]
  /** 값 막대의 길이(0 ~ 1) — `barWidth` 를 준 목록에서만 그린다(조직도 인원 막대, 리뷰 R-159). 글자 값이 같은 수를 말하므로 읽기 도구에는 숨긴다 */
  bar?: number
  children: TreeNode[]
}

/** 이름 칸 뒤의 값 칸 — 머리 글자 · 폭 · 고정폭 글꼴(코드). 숫자 칸은 오른쪽 맞춤이다 */
export type TreeColumn = { label: string; width: string; mono?: boolean }

type Flat = { node: TreeNode; level: number; parentId: string | null; path: string[] }

function flatten(nodes: TreeNode[], level = 1, parentId: string | null = null, path: string[] = []): Flat[] {
  return nodes.flatMap((n) => [{ node: n, level, parentId, path }, ...flatten(n.children, level + 1, n.id, [...path, n.id])])
}

/**
 * **나무 목록 하나**(rulebook 04-ui "나무 목록", 03-decisions 13-192) — 분류 관리의 분류 목록 · 조직 관리의 조직도가 같이 쓴다.
 * 이음선 · 하위가 있는 줄에만 펼치기(▾ · ▸) · 머리 오른쪽 "모두 펼치기 · 모두 접기" · 칸 머리와 세로로 맞춘 값 칸 · 0 은 흐리게 · 고른 줄 `--sel`.
 * 단계 · 말단 꼬리표는 두지 않는다. 처음에는 모두 펼치고, 펼침 상태는 주소에 싣지 않는다.
 *
 * 줄은 링크다(고르기는 지금처럼 `?class=` · `?org=` 주소). WAI-ARIA tree 의 "탐색 나무" 꼴 — 링크가 `treeitem` 이고 펼침(`aria-expanded`)은
 * 그 줄이 들고, 하위는 `group` 으로 `aria-owns` 한다. 탭 정류장은 하나(고른 줄, 없으면 첫 줄)이고 줄 사이는 화살표로 옮긴다 —
 * 위 · 아래 이동, 오른쪽 펼침(펼쳐 있으면 첫 하위로), 왼쪽 접힘(접혀 있거나 하위가 없으면 상위로), Home · End. Enter 는 링크 그대로.
 * ▾ · ▸ 는 마우스로 누르는 자리이고 이름("{이름} 펼치기")은 `title` 로 보인다 — 줄 안의 단추는 링크 안에 단추를 겹치게 되어 두지 않는다.
 */
export function TreeList({ title, titleId, nameLabel, columns, nodes, pickedId, baseHref, barWidth, note }: {
  title: string
  titleId: string
  /** 이름 칸 머리("분류" · "조직") */
  nameLabel: string
  columns: TreeColumn[]
  nodes: TreeNode[]
  pickedId: string | null
  /** 고른 줄을 다시 누르면 가는 곳(고르기 풀기) */
  baseHref: string
  /** 이름 칸과 값 칸 사이 막대 칸의 폭 — 주면 줄마다 `bar` 막대를 그린다 */
  barWidth?: string
  /** 머리 오른쪽 짧은 안내(예: 막대가 무엇을 뜻하는지) */
  note?: string
}) {
  const flat = useMemo(() => flatten(nodes), [nodes])
  const parents = useMemo(() => flat.filter((f) => f.node.children.length > 0).map((f) => f.node.id), [flat])
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const [focusId, setFocusId] = useState<string | null>(null)
  const refs = useRef(new Map<string, HTMLAnchorElement>())

  // 보이는 줄 — 접힌 상위 아래는 뺀다
  const visible = flat.filter((f) => !f.path.some((id) => closed.has(id)))
  // 탭 정류장 — 마지막으로 옮긴 줄, 없으면 고른 줄, 그것도 안 보이면 첫 줄
  const stop = [focusId, pickedId].find((id) => id && visible.some((f) => f.node.id === id)) ?? visible[0]?.node.id

  const cols = `minmax(0, 1fr) ${barWidth ? `${barWidth} ` : ''}${columns.map((c) => c.width).join(' ')}`

  const move = (id: string | undefined) => {
    if (!id) return
    setFocusId(id)
    refs.current.get(id)?.focus()
  }
  const toggle = (id: string, open: boolean) => {
    setClosed((s) => {
      const next = new Set(s)
      if (open) next.delete(id)
      else next.add(id)
      return next
    })
    // 초점이 접히는 줄 아래에 있었으면 접은 줄로 올린다(초점이 사라지지 않게)
    const at = flat.find((f) => f.node.id === focusId)
    if (!open && at?.path.includes(id)) move(id)
  }

  const onKey = (e: KeyboardEvent<HTMLAnchorElement>, f: Flat) => {
    const i = visible.findIndex((v) => v.node.id === f.node.id)
    const hasKids = f.node.children.length > 0
    const open = hasKids && !closed.has(f.node.id)
    let handled = true
    switch (e.key) {
      case 'ArrowDown': move(visible[i + 1]?.node.id); break
      case 'ArrowUp': move(visible[i - 1]?.node.id); break
      case 'Home': move(visible[0]?.node.id); break
      case 'End': move(visible[visible.length - 1]?.node.id); break
      case 'ArrowRight':
        if (hasKids && !open) toggle(f.node.id, true)
        else if (open) move(f.node.children[0].id)
        break
      case 'ArrowLeft':
        if (open) toggle(f.node.id, false)
        else move(f.parentId ?? undefined)
        break
      default: handled = false
    }
    if (handled) e.preventDefault()
  }

  const onTwisty = (e: MouseEvent, id: string, open: boolean) => {
    // 링크로 가지 않고 펼침만 바꾼다
    e.preventDefault()
    e.stopPropagation()
    toggle(id, !open)
  }

  const renderLevel = (list: TreeNode[], level: number, groupId?: string) => (
    <ul
      role={level === 1 ? 'tree' : 'group'} id={groupId} className={level === 1 ? 'tree__list' : 'tree__group'}
      aria-labelledby={level === 1 ? titleId : undefined}
    >
      {list.map((n) => {
        const f = flat.find((x) => x.node.id === n.id)!
        const hasKids = n.children.length > 0
        const open = hasKids && !closed.has(n.id)
        const picked = n.id === pickedId
        const sub = `${titleId}-g-${n.id}`
        return (
          <li key={n.id} role="none">
            <Link
              ref={(el) => { if (el) refs.current.set(n.id, el); else refs.current.delete(n.id) }}
              role="treeitem" className="tree__row" style={{ gridTemplateColumns: cols }} data-level={level}
              href={picked ? baseHref : n.href} scroll={false} prefetch={false}
              aria-level={level} aria-expanded={hasKids ? open : undefined} aria-owns={hasKids && open ? sub : undefined}
              aria-current={picked ? 'true' : undefined}
              tabIndex={n.id === stop ? 0 : -1}
              onKeyDown={(e) => onKey(e, f)} onFocus={() => setFocusId(n.id)}
            >
              <span className="tree__name" style={{ paddingLeft: `${6 + (level - 1) * 22}px` }}>
                {/* 이음선 — 위 단계마다 세로선 하나, 이 줄로 꺾는 가로선 하나. 세로선은 위 단계 ▾ 자리(폭 24px)의 가운데(6 + 12)를 지난다 */}
                {Array.from({ length: level - 1 }, (_, k) => (
                  <span key={k} aria-hidden="true" className="tree__guide" style={{ left: `${18 + k * 22}px` }} />
                ))}
                {level > 1 && <span aria-hidden="true" className="tree__elbow" style={{ left: `${18 + (level - 2) * 22}px` }} />}
                {hasKids ? (
                  <span
                    aria-hidden="true" className="tree__twisty" title={open ? common.treeCollapse(n.name) : common.treeExpand(n.name)}
                    onClick={(e) => onTwisty(e, n.id, open)}
                  >{open ? '▾' : '▸'}</span>
                ) : <span aria-hidden="true" className="tree__twisty" />}
                <span className="tree__label" title={n.name}>{n.name}</span>
              </span>
              {barWidth && (
                <span className="tree__bar" aria-hidden="true">
                  {(n.bar ?? 0) > 0 && <i style={{ width: `${Math.min(1, n.bar ?? 0) * 100}%` }} />}
                </span>
              )}
              {n.values.map((v, k) => (
                <span key={k} className={`tree__val${columns[k]?.mono ? ' tree__val--mono' : ''}${v.zero ? ' tree__val--zero' : ''}`}>{' '}{v.text}</span>
              ))}
            </Link>
            {open && renderLevel(n.children, level + 1, sub)}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="tree">
      <div className="tree__head">
        <h2 id={titleId} className="tree__title">{title}</h2>
        {note && <span className="tree__note">{note}</span>}
        {parents.length > 0 && (
          <span className="tree__all">
            <button type="button" className="tree__all-btn" onClick={() => setClosed(new Set())}>{common.treeExpandAll}</button>
            <span aria-hidden="true"> · </span>
            <button
              type="button" className="tree__all-btn"
              onClick={() => { setClosed(new Set(parents)); const top = flat.find((f) => f.node.id === focusId); if (top && top.level > 1) move(top.path[0]) }}
            >{common.treeCollapseAll}</button>
          </span>
        )}
      </div>
      <div className="tree__cols" aria-hidden="true" style={{ gridTemplateColumns: cols }}>
        <span>{nameLabel}</span>
        {barWidth && <span />}
        {columns.map((c) => <span key={c.label} className={c.mono ? undefined : 'tree__col--num'}>{c.label}</span>)}
      </div>
      {renderLevel(nodes, 1)}
    </div>
  )
}
