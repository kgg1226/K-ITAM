import { countText } from '@/core/domain/money-view'
import {
  appendKeep, encodeSelection, opParam, toggled, type FilterLine, type FilterMove, type FilterOp, type QueryKeep,
} from '@/core/domain/multi-filter'
import { common } from '@/core/locales/ko'
import { FilterLink, type FreshFilter } from './filter-link'
import { MoreMenu } from './more-menu'
import { splitFilterItems, type StatusItem } from './filter-items'

export type { StatusItem } from './filter-items'

/**
 * **필터 버튼 줄 하나**(03-decisions S-1 1안 · ⑬ · 13-7, step-U U-12a, R-36) — 건수가 붙은 버튼, 누르면 곧바로 거른다("적용" 없음).
 * 링크라서 스크립트 없이도 동작하고, 다른 거르기 조건(`keep`)은 그대로 들고 간다. 쪽 번호(`page`)는 버린다 — 걸러진 목록의 1쪽부터 본다.
 * 모든 목록 화면이 이 조각을 쓴다(완료 조건 3-1). 조각 이름은 예전 "상태 버튼" 때의 `StatusFilter` 그대로다(⑬).
 *
 * **여러 개를 고른다**(13-7) — 누르면 그 값을 넣거나 빼고, "전체"(값이 null 인 버튼)는 그 줄에서 고른 것을 모두 푼다.
 * 줄 끝에 **OR · AND 전환**을 그린다. 한 건이 두 값을 함께 가질 수 있는 줄(`overlappable`)만 AND 로 바꿀 수 있고, 값이 하나뿐인 줄은
 * OR 로 잠근 채 보인다 — AND 면 늘 0건이다. 버튼의 건수는 **그 버튼 하나만 골랐을 때**의 수다(다른 줄 조건은 걸린 채) — 부르는 쪽이 센다.
 *
 * - `defaults` · `emptyToken` — 기본으로 골라진 값이 있는 줄(계정의 "확인 필요")은 기본과 같으면 주소에서 빼고, 다 풀면 `emptyToken` 을 적는다.
 * - `collapseEmpty` — 0건인 버튼을 맨 끝 ⋯ 안으로 접는다(자산 목록만, 13-2). ⋯ 안의 줄도 누르면 곧바로 거르고, 고른 버튼은 접지 않는다.
 *
 * **다음 주소는 누를 때 만든다**(리뷰 R-63 아) — 그린 링크는 스크립트가 없을 때 · 새 탭으로 열 때만 쓰고, 그냥 누르면 그때의 주소에서
 * 이 줄의 값만 바꾼다(`FilterLink`). 주소가 바뀐 직후 화면이 아직 다시 그려지기 전에 다른 버튼을 눌러도 앞 상태가 섞이지 않는다.
 */
export function StatusFilter({
  path, param, selected, items, keep, label, op = 'or', overlappable = false,
  defaults, emptyToken, collapseEmpty = false, disableEmpty = false,
}: {
  /** 화면 주소(`/ko/assets` 처럼 언어 포함) */
  path: string
  /** 이 버튼들이 바꾸는 검색 조건 이름(`status` 같은 것). 묶음은 `<이름>Op` */
  param: string
  /** 지금 고른 값(기본이 적용된 뒤) */
  selected: readonly string[]
  items: StatusItem[]
  /** 그대로 들고 갈 다른 검색 조건 */
  keep: QueryKeep
  /** 화면 읽기 프로그램이 읽을 묶음 이름 */
  label: string
  /** 지금 줄의 묶음 */
  op?: FilterOp
  /** 한 건이 두 값을 함께 가질 수 있는 줄 — AND 로 바꿀 수 있다. 아니면 OR 로 잠근다 */
  overlappable?: boolean
  defaults?: readonly string[]
  emptyToken?: string
  collapseEmpty?: boolean
  /**
   * 0건인 버튼을 숨기지 않고 비활성으로 둔다(소프트웨어 현황 인포그래픽형, 리뷰 R-154 · 시안 README "소프트웨어 목록") — 건수가 바뀌어도
   * 버튼 자리가 흔들리지 않게. 고른 버튼과 "전체" 는 0건이어도 누를 수 있다(고른 것을 풀어야 하므로)
   */
  disableEmpty?: boolean
}) {
  const order = items.flatMap((it) => (it.value === null ? [] : [it.value]))
  const href = (next: readonly string[], nextOp: FilterOp) => {
    const q = appendKeep(new URLSearchParams(), keep, [param, opParam(param), 'page'])
    for (const v of encodeSelection(next, { defaults, emptyToken })) q.append(param, v)
    // 묶음은 고른 값이 있을 때만 적는다 — 다 풀면 OR 로 돌아간다
    if (overlappable && nextOp === 'and' && next.length > 0) q.set(opParam(param), 'and')
    const s = q.toString()
    return s ? `${path}?${s}` : path
  }
  const target = (it: StatusItem) => href(it.value === null ? [] : toggled(selected, it.value, order), op)
  const isOn = (it: StatusItem) => (it.value === null ? selected.length === 0 : selected.includes(it.value))
  // 누를 때 다음 주소를 만드는 규칙(리뷰 R-63 아) — 그린 링크와 같은 규칙을 그때의 주소에 건다
  const line: FilterLine = { param, order, overlappable, defaults, emptyToken }
  const keepKeys = Object.keys(keep).filter((k) => k !== param && k !== opParam(param) && k !== 'page')
  const fresh = (move: FilterMove): FreshFilter => ({ path, line, move, keepKeys })
  const moveOf = (it: StatusItem): FilterMove => (it.value === null ? { kind: 'clear' } : { kind: 'toggle', value: it.value })
  const { shown, folded } = splitFilterItems(items, selected, collapseEmpty)
  return (
    <nav className="status-filter" aria-label={label}>
      {shown.map((it) => {
        const on = isOn(it)
        if (disableEmpty && it.value !== null && it.count === 0 && !on) {
          return (
            <span key={it.value} className="status-btn status-btn--off" aria-disabled="true">
              {it.label}
              <span className="status-btn__count num">{countText(it.count)}</span>
            </span>
          )
        }
        return (
          <FilterLink key={it.value ?? '*'} href={target(it)} fresh={fresh(moveOf(it))} className={on ? 'status-btn status-btn--on' : 'status-btn'} current={on}>
            {it.label}
            <span className="status-btn__count num">{countText(it.count)}</span>
          </FilterLink>
        )
      })}
      {folded.length > 0 && (
        <MoreMenu
          buttonClass="status-btn status-btn--more"
          label={common.moreFilters}
          items={folded.map((it) => ({ label: `${it.label} ${countText(it.count)}`, href: target(it), fresh: fresh(moveOf(it)) }))}
        />
      )}
      <OpToggle
        label={label} op={op} locked={!overlappable}
        or={{ href: href(selected, 'or'), fresh: fresh({ kind: 'op', op: 'or' }) }}
        and={{ href: href(selected, 'and'), fresh: fresh({ kind: 'op', op: 'and' }) }}
      />
    </nav>
  )
}

/**
 * 줄 끝의 **OR · AND 전환**(13-7). 말은 AND · OR 그대로 쓰고 처음 보이는 곳에 뜻을 붙인다(06-glossary) — 단추의 이름이 뜻까지 읽는다.
 * 잠근 줄은 AND 를 누를 수 없게 그린다(전환을 잠근 채 보임).
 */
export function OpToggle({ label, op, locked, or, and }: {
  label: string
  op: FilterOp
  locked: boolean
  /** OR · AND 단추가 갈 곳 — 그린 링크와 누를 때 만드는 규칙(리뷰 R-63 아) */
  or?: { href: string; fresh: FreshFilter }
  and?: { href: string; fresh: FreshFilter }
}) {
  const t = common.filterOp
  return (
    <span className={locked ? 'op-toggle op-toggle--locked' : 'op-toggle'} role="group" aria-label={`${label} ${t.group}`}
      title={locked ? t.lockedHelp : t.help}>
      {locked || !or || !and ? (
        <>
          <span className="op-toggle__btn op-toggle__btn--on" aria-label={t.orName}>OR</span>
          <span className="op-toggle__btn" aria-disabled="true" aria-label={t.andLockedName}>AND</span>
        </>
      ) : (
        <>
          <FilterLink href={or.href} fresh={or.fresh} className={op === 'or' ? 'op-toggle__btn op-toggle__btn--on' : 'op-toggle__btn'} current={op === 'or'} label={t.orName}>OR</FilterLink>
          <FilterLink href={and.href} fresh={and.fresh} className={op === 'and' ? 'op-toggle__btn op-toggle__btn--on' : 'op-toggle__btn'} current={op === 'and'} label={t.andName}>AND</FilterLink>
        </>
      )}
    </span>
  )
}

/** 거르기 폼이 다른 줄의 고른 값을 들고 가는 숨은 칸들 — 값 목록은 칸을 되풀이한다(`status=a&status=b`) */
export function HiddenKeep({ keep }: { keep: QueryKeep }) {
  const pairs = [...appendKeep(new URLSearchParams(), keep).entries()]
  return <>{pairs.map(([k, v], i) => <input key={`${k}-${i}`} type="hidden" name={k} value={v} />)}</>
}
