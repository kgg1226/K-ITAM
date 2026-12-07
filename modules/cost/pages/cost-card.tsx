'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { won } from '@/core/domain/money-view'
import type { CostLineDto, CostPersonDto, CostTabDto } from '../dto'
import { ko } from '../locales/ko'
import { accountListHref, softwareHref } from '@/core/ui/links'

const d = ko.dash

/** 요약 한 칸 — "월 환산 ₩4,812,000 지난달 대비 +₩66,000" */
export type CostFigure = { label: string; value: string; unit?: string; sub?: string; tone?: 'up' | 'down' | 'warn' }

/**
 * 대시보드 비용 카드(screens.md "대시보드", 시안 `Main.png` · `CostTabs.png`). 비교 기준을 누르면 카드 안만 바뀐다 —
 * 네 보기의 숫자는 처음에 함께 받는다(클라이언트 상태). 원형 그래프는 CSS 로 그린다(06-tech-choices — 차트 라이브러리 없음).
 */
export function CostCard({ id, title, basis, figures, tabs, users, notes, locale, empty = d.empty, extra, initialTab, tabLinks }: {
  /** 소프트웨어 이름 링크의 언어(step-U U-12k) */
  locale: string
  id: string
  title: string
  basis: string
  figures: CostFigure[]
  tabs: CostTabDto[]
  users?: { averageKrw: string | null; people: CostPersonDto[] } | null
  notes: string[]
  /** 줄이 없을 때의 문구 — 기본 "이번 달에 셀 비용이 없습니다."(03-decisions 13-77 — 소프트웨어 카드는 까닭을 말할 수 있다) */
  empty?: string
  /** 비교 기준 아래 · 안내 줄 위에 그릴 것 — 소프트웨어 카드의 "이번 달에 셀 비용" 표(03-decisions 13-105, 서버가 그려 넘긴다) */
  extra?: ReactNode
  /** 처음 연 비교 기준(주소의 `card` — 재무 상세 팀별에서 왔을 때 "팀별", 리뷰 R-100). 없는 기준이면 첫 기준 */
  initialTab?: string
  /** 비교 기준마다 본문 머리의 이동 — 팀별의 "1인당 월간 비용 추이 →"(screens "재무 상세", 리뷰 R-100) */
  tabLinks?: Partial<Record<string, { label: string; href: string }>>
}) {
  const [key, setKey] = useState(tabs.some((t) => t.key === initialTab) ? initialTab : tabs[0]?.key)
  const tab = tabs.find((t) => t.key === key) ?? tabs[0]
  return (
    <section className="cost-card" aria-labelledby={`${id}-title`}>
      <header className="cost-card__head">
        <h2 id={`${id}-title`}>{title}</h2>
        <span className="cost-card__basis">{basis}</span>
        {tabs.length > 1 ? (
          <div className="cost-card__seg" role="tablist" aria-label={d.tabsLabel}>
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={`${id}-tab-${t.key}`}
                aria-selected={t.key === tab?.key}
                aria-controls={`${id}-panel`}
                className={t.key === tab?.key ? 'is-on' : undefined}
                onClick={() => setKey(t.key)}
              >
                {d.tabs[t.key]}
              </button>
            ))}
          </div>
        ) : null}
      </header>

      <dl className="cost-card__figures">
        {figures.map((f) => (
          <div key={f.label} className={f.tone === 'warn' ? 'is-warn' : undefined}>
            <dt>{f.label}</dt>
            <dd>
              <b>{f.value}</b>
              {f.unit ? <span className="cost-card__unit">{f.unit}</span> : null}
              {f.sub ? <span className={`cost-card__sub${f.tone === 'up' ? ' is-up' : f.tone === 'down' ? ' is-down' : ''}`}>{f.sub}</span> : null}
            </dd>
          </div>
        ))}
      </dl>

      {tab ? (
        <div className="cost-card__body" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${tab.key}`}>
          {tabLinks?.[tab.key] && (
            <p className="cost-card__go"><Link href={tabLinks[tab.key]!.href}>{tabLinks[tab.key]!.label} <span aria-hidden="true">→</span></Link></p>
          )}
          {tab.key === 'user' && users ? <UserRank users={users} empty={empty} /> : <Breakdown tab={tab} locale={locale} empty={empty} />}
        </div>
      ) : null}

      {extra}

      {notes.map((n) => <p key={n} className="cost-card__note">{n}</p>)}
    </section>
  )
}

const color = (l: CostLineDto) => (l.tone ? `var(--c${l.tone})` : 'var(--cg)')

/** 원형 그래프 + 목록 */
function Breakdown({ tab, locale, empty }: { tab: CostTabDto; locale: string; empty: string }) {
  const total = tab.lines.reduce((s, l) => s + Number(l.amountKrw), 0)
  let at = 0
  const stops = tab.lines.map((l) => {
    const from = at
    at += total > 0 ? (Number(l.amountKrw) / total) * 100 : 0
    return `${color(l)} ${from}% ${at}%`
  })
  const label = tab.lines.map((l) => `${l.label} ${l.percent}%`).join(', ')
  if (tab.lines.length === 0) return <p className="cost-card__empty">{empty}</p>
  return (
    <div className="cost-card__split">
      <div
        className="cost-donut"
        role="img"
        aria-label={`${d.donut(d.tabs[tab.key])} — ${label}`}
        style={{ background: total > 0 ? `conic-gradient(${stops.join(', ')})` : 'var(--neutF)' }}
      >
        <div className="cost-donut__hole">
          <span>{tab.center.label}</span>
          <b>{tab.center.count}</b>
          <span>{tab.center.unit}</span>
        </div>
      </div>
      <ul className="cost-lines">
        {tab.lines.map((l, i) => (
          <li key={`${l.label}-${i}`}>
            <i className="cost-lines__dot" style={{ background: color(l) }} aria-hidden />
            <span className="cost-lines__name">
              <b>{l.softwareId ? <Link href={softwareHref(locale, l.softwareId)}>{l.label}</Link> : l.label}</b>
              {l.note ? (
                <span className={l.warn ? 'cost-lines__note is-warn' : 'cost-lines__note'}>
                  {/* 이용 좌석 → 그 소프트웨어로 거른 계정 관리(step-U 연결 이동 표 "대시보드") */}
                  {l.softwareId && l.seatNote ? <Link href={accountListHref(locale, { softwareId: l.softwareId, view: 'all' })}>{l.note}</Link> : l.note}
                </span>
              ) : null}
              {l.href ? <Link href={l.href} className="cost-lines__more">{d.seeAll}</Link> : null}
            </span>
            <span className="cost-lines__amount">{won(l.amountKrw)}</span>
            <span className="cost-lines__pct">{l.percent.toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const TOP_PEOPLE = 5

/** 사용자별 — 1인당 평균과 금액 순위. 다섯 사람 뒤는 펼쳐 본다 */
function UserRank({ users, empty }: { users: { averageKrw: string | null; people: CostPersonDto[] }; empty: string }) {
  const row = (p: CostPersonDto) => (
    <li key={p.rank}>
      <span className="cost-rank__no">{p.rank}</span>
      <span className="cost-lines__name"><b>{p.name}</b><span className="cost-lines__note">{p.note}</span></span>
      <span className="cost-lines__amount">{won(p.amountKrw)}</span>
      <span className="cost-lines__pct">{p.ratio ?? ''}</span>
    </li>
  )
  if (users.people.length === 0) return <p className="cost-card__empty">{empty}</p>
  return (
    <div className="cost-rank">
      <p className="cost-rank__avg">
        {d.userAverage} <b>{users.averageKrw === null ? '—' : won(users.averageKrw)}</b> <span>{d.userAverageNote}</span>
      </p>
      <ol className="cost-lines">{users.people.slice(0, TOP_PEOPLE).map(row)}</ol>
      {users.people.length > TOP_PEOPLE ? (
        <details className="cost-rank__all">
          <summary>{d.userAll(users.people.length)} →</summary>
          <ol className="cost-lines">{users.people.slice(TOP_PEOPLE).map(row)}</ol>
        </details>
      ) : null}
    </div>
  )
}
