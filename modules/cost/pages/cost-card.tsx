'use client'

import Link from 'next/link'
import { SeatUse } from '@/core/ui/seat-tag'
import { useState, type ReactNode } from 'react'
import { won } from '@/core/domain/money-view'
import type { CostLineDto, CostPersonDto, CostTabDto, TeamCostRowDto } from '../dto'
import { ko } from '../locales/ko'
import { percentOf, perHead, sortTeams, teamTableRows, type SortDir, type TeamSort } from '../rules'
import { accountListHref, softwareHref } from '@/core/ui/links'

const d = ko.dash

/** 요약 한 칸 — "월 환산 ₩4,812,000 지난달 대비 +₩66,000" */
export type CostFigure = { label: string; value: string; unit?: string; sub?: string; tone?: 'up' | 'down' | 'warn' }

/**
 * 대시보드 비용 카드(screens.md "대시보드", 시안 `Main.png` · `CostTabs.png`). 비교 기준을 누르면 카드 안만 바뀐다 —
 * 네 보기의 숫자는 처음에 함께 받는다(클라이언트 상태). 원형 그래프는 CSS 로 그린다(06-tech-choices — 차트 라이브러리 없음).
 */
export function CostCard({ id, title, basis, figures, tabs, users, notes, locale, empty = d.empty, extra, initialTab, tabLinks, teamView }: {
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
  /** 팀별 표를 처음 연 정렬 · 꺼낼 팀(주소의 `sort` · `team` — 팀별 1인당 화면에서 팀을 눌러 왔을 때, 13-204 ③) */
  teamView?: { sort: TeamSort | null; team: string | null }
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
          {tab.key === 'user' && users ? <UserRank users={users} empty={empty} />
            : tab.teams ? <TeamTable tab={tab} teams={tab.teams} id={id} empty={empty} view={teamView} />
            : <Breakdown tab={tab} locale={locale} empty={empty} />}
        </div>
      ) : null}

      {extra}

      {notes.map((n) => <p key={n} className="cost-card__note">{n}</p>)}
    </section>
  )
}

const color = (l: CostLineDto) => (l.tone ? `var(--c${l.tone})` : 'var(--cg)')

/** 원형 그래프 — 줄의 금액 비율과 범주색 */
function Donut({ tab, lines }: { tab: CostTabDto; lines: CostLineDto[] }) {
  const total = lines.reduce((s, l) => s + Number(l.amountKrw), 0)
  let at = 0
  const stops = lines.map((l) => {
    const from = at
    at += total > 0 ? (Number(l.amountKrw) / total) * 100 : 0
    return `${color(l)} ${from}% ${at}%`
  })
  const label = lines.map((l) => `${l.label} ${l.percent}%`).join(', ')
  return (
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
  )
}

/** 원형 그래프 + 목록 */
function Breakdown({ tab, locale, empty }: { tab: CostTabDto; locale: string; empty: string }) {
  if (tab.lines.length === 0) return <p className="cost-card__empty">{empty}</p>
  return (
    <div className="cost-card__split">
      {/* 들여 쓴 공용 줄(R-273)은 앞 줄 금액에 이미 들어 있어 그래프에 다시 넣지 않는다 */}
      <Donut tab={tab} lines={tab.lines.filter((l) => !l.sub)} />
      <ul className="cost-lines">
        {tab.lines.map((l, i) => (
          <li key={`${l.label}-${i}`} className={l.sub ? 'cost-lines__sub' : undefined}>
            <i className="cost-lines__dot" style={l.sub ? undefined : { background: color(l) }} aria-hidden />
            <span className="cost-lines__name">
              <b>{l.softwareId ? <Link href={softwareHref(locale, l.softwareId)}>{l.label}</Link> : l.label}</b>
              {/* 시트(13-193 ①) — "사용 n시트" 와 막대, 넘을 때만 "n시트 초과" · 남을 때만 "미사용 n시트". 상한 숫자는 없다.
                  "사용 n시트" → 그 소프트웨어로 거른 계정 관리(step-U 연결 이동 표 "대시보드") */}
              {l.seat && (
                <Link className="cost-lines__seat" href={accountListHref(locale, { softwareId: l.softwareId!, view: 'all' })}>
                  <SeatUse used={l.seat.used} total={l.seat.total} over={l.seat.over} idle={l.seat.idle} />
                </Link>
              )}
              {l.note ? <span className={l.warn ? 'cost-lines__note is-warn' : 'cost-lines__note'}>{l.note}</span> : null}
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

/** 범주색 여섯(design-system "차트") — 정렬한 순서의 앞 여섯, 나머지는 회색 "그 외"(13-204 ④) */
const TONES = 6
const COLS: TeamSort[] = ['label', 'people', 'perHead', 'amount']
type TeamLine = { key: string; label: string; people: number | null; perHead: bigint | null; amount: bigint; tone: number | null; note: string | null }

/**
 * 소프트웨어 비용 카드의 팀별 보기 — 열 팀 · 인원 · 1인당 · 금액의 표(03-decisions 13-204, 리뷰 R-114). 열 제목 버튼을 누르면 그 값으로 정렬,
 * 다시 누르면 반대(처음 누르면 오름차순 — Modern Web Guidance sortable-table). 기본은 금액 큰 순. 순위 숫자 · 색 강조는 없다. 정렬한 순서의
 * 앞 여섯에 범주색, 나머지는 회색 "그 외 팀" 한 줄 — 팀별 1인당 화면에서 고른 팀이 그 안에 들면 그 팀만 "그 외" 위에 꺼낸다.
 * 끝의 회색 줄(조직 없음 · 퇴사자 · 미사용 · 공통 계약)은 정렬하지 않는다. 그 줄들의 인원 · 1인당 칸은 05-questions R114-1 답 전까지 비워 둔다
 * (조직 없음은 팀과 같은 셈이라 적는다).
 */
function TeamTable({ tab, teams, id, empty, view }: {
  tab: CostTabDto; teams: TeamCostRowDto[]; id: string; empty: string; view?: { sort: TeamSort | null; team: string | null }
}) {
  const [sort, setSort] = useState<{ key: TeamSort; dir: SortDir }>({ key: view?.sort ?? 'amount', dir: 'descending' })
  const rows = teams.map((t) => ({ ...t, perHead: t.perHeadKrw === null ? null : BigInt(t.perHeadKrw), amount: BigInt(t.amountKrw) }))
  const total = rows.reduce((s, r) => s + r.amount, 0n) + tab.lines.reduce((s, l) => s + BigInt(l.amountKrw), 0n)
  const { top, picked, rest } = teamTableRows(sortTeams(rows, sort.key, sort.dir), TONES, (r) => r.orgId === view?.team)
  const restPeople = rest.reduce((s, r) => s + r.people, 0)
  const restAmount = rest.reduce((s, r) => s + r.amount, 0n)
  const team = (r: (typeof rows)[number], tone: number | null): TeamLine => ({ key: r.orgId, label: r.label, people: r.people, perHead: r.perHead, amount: r.amount, tone, note: null })
  const sorted: TeamLine[] = [
    ...top.map((r, i) => team(r, i + 1)),
    ...(picked ? [team(picked, null)] : []),
    ...(rest.length > 0 ? [{ key: 'rest', label: d.restTeam, people: restPeople, perHead: perHead(restAmount, restPeople), amount: restAmount, tone: null, note: null }] : []),
  ]
  const gray: TeamLine[] = tab.lines.map((l) => ({
    key: `gray:${l.label}`, label: l.label, people: l.people ?? null, perHead: l.perHeadKrw ? BigInt(l.perHeadKrw) : null, amount: BigInt(l.amountKrw), tone: null, note: l.note,
  }))
  const all = [...sorted, ...gray]
  if (all.length === 0) return <p className="cost-card__empty">{empty}</p>
  const donut: CostLineDto[] = all.map((l) => ({
    label: l.label, note: null, warn: false, amountKrw: l.amount.toString(), percent: percentOf(l.amount, total), tone: l.tone, href: null,
  }))
  const click = (key: TeamSort) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'ascending' ? 'descending' : 'ascending' }))
  const capId = `${id}-team-cap`
  const c = d.teamCols
  const row = (l: TeamLine, isGray: boolean) => (
    <tr key={l.key} className={isGray ? 'cost-team__gray' : undefined}>
      <th scope="row">
        <span className="cost-team__name">
          <i className="cost-lines__dot" style={{ background: l.tone ? `var(--c${l.tone})` : 'var(--cg)' }} aria-hidden />
          <span className="cost-team__text">
            <b>{l.label}</b>
            {l.note ? <span className="cost-lines__note">{l.note}</span> : null}
          </span>
        </span>
      </th>
      {/* 끝 회색 줄(퇴사자 · 미사용 시트 · 공통 계약)은 인원 · 1인당이 없다 — "—"(03-decisions 13-222 ①) */}
      <td className="num">{l.people === null ? '—' : d.people(l.people)}</td>
      <td className="num">{l.people === null || l.perHead === null ? '—' : won(l.perHead.toString())}</td>
      <td className="num">{won(l.amount.toString())}</td>
    </tr>
  )
  return (
    <div className="cost-card__split">
      <Donut tab={tab} lines={donut} />
      {/* 좁은 화면에서는 이 칸 안에서만 가로로 민다 — 키보드로도 밀 수 있게 초점을 받고, 표 제목으로 이름을 단다(Modern Web Guidance sortable-table · responsive-table) */}
      <div className="cost-team" role="region" aria-labelledby={capId} tabIndex={0}>
        <table className="cost-team__table">
          <caption id={capId} className="sr-only">{d.tabs.team}</caption>
          <thead>
            <tr>
              {COLS.map((k) => (
                <th key={k} scope="col" className={k === 'label' ? undefined : 'num'} aria-sort={sort.key === k ? sort.dir : undefined}>
                  <button type="button" onClick={() => click(k)}>
                    {c[k]}
                    <svg className="cost-team__arrow" aria-hidden="true" viewBox="0 0 10 10" width="10" height="10"><path className="cost-team__up" d="M2 4l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.4" /><path className="cost-team__down" d="M2 6l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((l) => row(l, l.tone === null))}
            {gray.map((l) => row(l, true))}
          </tbody>
        </table>
      </div>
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
