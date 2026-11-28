import type { ReactNode } from 'react'
import Link from 'next/link'
import type { Ctx } from '@/core/domain/auth/ctx'
import { panelsOf, type Panel, type PanelPlace, type PanelProps } from '@/core/slots'
import { errFields, log } from '@/core/infra/log'
import { common } from '@/core/locales/ko'

/** 조각 하나를 그린 결과. 실패하면 그 자리만 비운다. */
export type PanelResult = { ok: true; node: ReactNode } | { ok: false }

/**
 * 조각들을 불러 그린다. **하나가 실패해도 나머지와 화면은 그대로다**(05-questions U2-1) —
 * 실패한 조각은 그 자리에 "불러오지 못했습니다" 만 둔다. 로그에는 자리와 순서만 남긴다(절대 규칙 9).
 */
export async function loadPanels(
  list: readonly Pick<Panel, 'place' | 'order' | 'load'>[],
  props: PanelProps,
): Promise<PanelResult[]> {
  return Promise.all(
    list.map(async (p): Promise<PanelResult> => {
      try {
        const { default: Render } = await p.load()
        // 서버 컴포넌트를 함수로 불러 기다린다 — 데이터를 읽다 난 오류를 여기서 잡는다.
        return { ok: true, node: await Render(props) }
      } catch (e) {
        log.warn({ place: p.place, order: p.order, ...errFields(e) }, '화면 조각을 그리지 못했다')
        return { ok: false }
      }
    }),
  )
}

function PanelBox({ place, result, tab }: { place: PanelPlace; result: PanelResult; tab?: string }) {
  return (
    <div className="panel" data-place={place} data-tab={tab}>
      {result.ok ? result.node : <p className="panel__fail" role="status">{common.panelFailed}</p>}
    </div>
  )
}

/**
 * 그 자리에 등록된 조각을 위아래로 그린다(04-architecture "모듈이 core 에 맡기는 것"). 등록된 것이 없으면 아무것도
 * 그리지 않는다 — 빈 등록으로도 화면이 그대로다. 화면은 core 만 부르고 조각을 가진 모듈을 모른다.
 * **탭 달린 조각(`tab`)은 여기서 그리지 않는다** — `PanelTabs` 의 몫이다.
 */
export async function Panels({ ctx, place, locale, subjectId }: { ctx: Ctx; place: PanelPlace; locale: string; subjectId?: string }) {
  const list = panelsOf(ctx, place).filter((p) => !p.tab)
  if (list.length === 0) return null
  const done = await loadPanels(list, { ctx, locale, subjectId })
  return <>{done.map((r, i) => <PanelBox key={`${place}-${list[i]!.order}`} place={place} result={r} />)}</>
}

/** 보일 탭 하나. `count` 가 `undefined` 면 건수를 읽다 실패한 것 — 탭은 두고 건수만 비운다 */
export type PanelTabState = { panel: Panel; key: string; label: string; count: number | undefined }

/**
 * 탭 달린 조각의 건수를 모두 읽는다(04-architecture "조각을 탭으로", 03-decisions 13-22). `count` 가 `null` 이면 그 조각이
 * 보이지 않는 사람이다 — 탭째 뺀다. 건수를 읽다 실패하면 탭은 남기고 건수만 비운다(조각 하나의 실패가 화면을 깨지 않는다).
 */
export async function loadTabs(list: readonly Panel[], props: PanelProps): Promise<PanelTabState[]> {
  const got = await Promise.all(
    list.map(async (p): Promise<PanelTabState | null> => {
      const tab = p.tab!
      try {
        const n = await tab.count(props)
        return n === null ? null : { panel: p, key: tab.key, label: tab.label, count: n }
      } catch (e) {
        log.warn({ place: p.place, order: p.order, ...errFields(e) }, '화면 조각의 건수를 읽지 못했다')
        return { panel: p, key: tab.key, label: tab.label, count: undefined }
      }
    }),
  )
  return got.filter((t): t is PanelTabState => t !== null)
}

/** 고른 탭 — 주소의 `?tab=` 이 보이는 탭이면 그것, 없거나 모르는 값(숨겨진 탭 포함)이면 보이는 첫 탭 */
export function pickTab(tabs: readonly Pick<PanelTabState, 'key'>[], want: string | undefined): string | null {
  if (tabs.length === 0) return null
  return tabs.some((t) => t.key === want) ? want! : tabs[0]!.key
}

/**
 * 탭 달린 조각을 탭으로 그린다(04-architecture "조각을 탭으로"). 탭 줄은 **링크**다 — 고른 탭이 주소(`?tab=`)에 남고, 서버가
 * **고른 탭의 조각 하나만** 불러 그린다. 주소를 바꾸는 이동이라 ARIA 의 tablist 가 아니라 `nav` + `aria-current` 로 둔다.
 * 보이는 탭이 없으면 아무것도 그리지 않는다.
 */
export async function PanelTabs({ ctx, place, locale, subjectId, current, href, label }: {
  ctx: Ctx
  place: PanelPlace
  locale: string
  subjectId?: string
  /** 주소의 `?tab=` 값 */
  current: string | undefined
  /** 탭 링크의 앞부분 — 이 화면의 경로(검색어 없이). 탭을 바꾸면 그 화면의 다른 칸(`?edit=` 등)은 닫힌다 */
  href: string
  /** 탭 줄의 이름(화면 읽기 프로그램용) */
  label: string
}) {
  const props: PanelProps = { ctx, locale, subjectId }
  const tabs = await loadTabs(panelsOf(ctx, place).filter((p) => p.tab), props)
  const on = pickTab(tabs, current)
  if (on === null) return null
  const chosen = tabs.find((t) => t.key === on)!
  const [result] = await loadPanels([chosen.panel], props)
  return (
    <>
      <nav className="tabs tabs--panels" aria-label={label}>
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`${href}?tab=${t.key}`}
            scroll={false}
            className={t.key === on ? 'tabs__on' : undefined}
            aria-current={t.key === on ? 'page' : undefined}
          >
            {t.label}
            {t.count !== undefined && <span className="tabs__count">{t.count}</span>}
          </Link>
        ))}
      </nav>
      <PanelBox place={place} result={result!} tab={on} />
    </>
  )
}
