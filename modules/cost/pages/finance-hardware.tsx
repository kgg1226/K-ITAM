import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { won } from '@/core/domain/money-view'
import { FilterBar } from '@/core/ui/filter-bar'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { assetHref, assetListHref, financeHardwareHref } from '@/core/ui/links'
import { pageParam } from '@/core/domain/page-range'
import { ExcludedList } from './excluded-list'
import { getHardwareFinance } from '../service'
import type { HardwareFinanceDto, ReplacementCellDto } from '../dto'
import { ko } from '../locales/ko'

const h = ko.hw

/** 막대 몫(천분율) — 0 이 아니면 적어도 1 이 보이게 */
function share(part: bigint, max: bigint): number {
  if (max <= 0n || part <= 0n) return 0
  return Math.max(1, Number((part * 1000n) / max))
}

/** 교체 예상가 칸 글 — "₩n · n대 (평균가 n대)". 대수가 0 이면 금액만 */
function cellText(c: ReplacementCellDto | undefined): string {
  if (!c) return h.none
  const money = c.krw === undefined ? null : won(c.krw)
  if (c.count === 0) return money ?? h.none
  return [money, h.count(c.count)].filter(Boolean).join(' · ') + (c.averaged > 0 ? ` ${h.averaged(c.averaged)}` : '')
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: h.title }

/**
 * 하드웨어 자산 감가액 · 잔존가와 교체 예상가(screens "재무 상세" `/finance/hardware`, 03-flows 13 "하드웨어 감가상각", 03-decisions 13-187 ·
 * 13-188, 리뷰 R-99, 기준 시안 `docs/design/mockup/finance-1204/Finance-Hardware`). `cost` 조회와 `cost.dashHardware` 가 없으면 404 —
 * 주소로 직접 와도 같다. 금액 칸은 `cost.amount`, 교체 예상가는 `cost.replacement` 가 보일 때만 dto 에 있다.
 *
 * 그래프는 막대만이고, 막대 옆에 이름 · 금액을 글로 적는다 — 색만으로 가르지 않는다(올해 · 내년 칸 안에도 "올해 n대" 글).
 */
export default async function FinanceHardwarePage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ category?: string | string[]; excluded?: string; page?: string }>
}) {
  const ctx = await requireCtx()
  if (!canSeeCost(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const category = typeof q.category === 'string' && q.category !== 'all' ? q.category : null
  // "계산 제외" 펼침과 그 쪽은 주소에 남긴다(13-363 ④). 접혀 있으면 서버는 숫자만 보낸다(②)
  const excludedOpen = q.excluded === '1'
  const d = await orNotFound(getHardwareFinance(ctx, category, undefined, excludedOpen ? pageParam(q.page) : null))
  const catKeep = d.category ?? undefined

  return (
    <section className="fin-page">
      {/* 비용·계약의 탭 한 줄(screens/cost "비용·계약의 탭", 13-393 ② · 리뷰 R-336) — 예전 "대시보드 › 재무 › 이름" 줄을 대신한다 */}
      <Tabs items={tabsOf(ctx, '/finance/hardware')} current="/finance/hardware" locale={locale} />
      <PageHead title={h.title} />
      <FilterBar label={h.category} search={(
        <div>
          <label htmlFor="fin-category">{h.category}</label>
          <select id="fin-category" name="category" defaultValue={d.category ?? 'all'}>
            <option value="all">{h.all}</option>
            {d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )} />

      {d.rows.length === 0 ? <p className="fin-page__empty">{h.empty}</p> : (
        <>
          <ResidualBars d={d} />
          {d.replacement && <ReplacementBars d={d} />}
          <Table d={d} locale={locale} />
        </>
      )}
      {/* 계산 제외 — 누르면 그 자리에서 한 쪽 50건을 펼친다(13-199 ② · 13-363). 줄은 숫자를 센 함수가 같이 만든다 — 자산 목록에 거르기를 더하지 않는다 */}
      {d.excluded > 0 && (
        <ExcludedList
          button={h.excludedButton(d.excluded)} why={h.excludedWhy}
          rows={d.excludedRows.map((r) => ({ id: r.id, name: r.name, missing: r.missing.map((m) => h.missing[m]).join(' · '), href: assetHref(locale, r.id) }))}
          range={d.excludedRange} total={d.excluded}
          path={financeHardwareHref(locale)} keep={{ category: catKeep, excluded: '1' }}
          toggleHref={financeHardwareHref(locale, { category: catKeep, ...(excludedOpen ? {} : { excluded: '1' as const }) })}
        />
      )}

      {/* 처분 손실은 값 한 줄로 — 정의는 이름 title(13-247 ① · 리뷰 R-212). 예전 정의 상자 넷 · 아래 주석은 걷었다 */}
      <p className="fin-page__loss"><span title={h.lossHelp}>{h.lossTitle}</span> <b>{h.lossHead(d.thisYear, d.loss.krw === undefined ? null : won(d.loss.krw), d.loss.count)}</b></p>
    </section>
  )
}

function ResidualBars({ d }: { d: HardwareFinanceDto }) {
  const max = d.rows.reduce((m, r) => (r.residualKrw && BigInt(r.residualKrw) > m ? BigInt(r.residualKrw) : m), 0n)
  return (
    <section className="fin-page__card" aria-labelledby="fin-residual">
      <div className="fin-page__head">
        <h2 id="fin-residual" title={h.residualHelp}>{h.residualTitle}</h2>
        {d.totals.residualKrw !== undefined && <span>{h.total} <b>{won(d.totals.residualKrw)}</b></span>}
        {d.totals.costKrw !== undefined && d.totals.accumulatedKrw !== undefined && (
          <span className="fin-page__muted">{h.costMinus(won(d.totals.costKrw), won(d.totals.accumulatedKrw))}</span>
        )}
      </div>
      <ul className="fin-page__bars">
        {d.rows.map((r) => (
          <li key={r.key}>
            <span className="fin-page__label">{r.label}<small>{h.rowSub(r.count, r.years)}</small></span>
            <span className="fin-page__track" aria-hidden="true">
              <span className="fin-page__fill" style={{ inlineSize: `${share(r.residualKrw ? BigInt(r.residualKrw) : 0n, max) / 10}%` }} />
            </span>
            <span className="fin-page__value">{r.residualKrw === undefined ? h.none : won(r.residualKrw)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ReplacementBars({ d }: { d: HardwareFinanceDto }) {
  const sum = (r: HardwareFinanceDto['rows'][number]) => BigInt(r.thisYear?.krw ?? '0') + BigInt(r.nextYear?.krw ?? '0')
  const rows = d.rows.filter((r) => (r.thisYear?.count ?? 0) + (r.nextYear?.count ?? 0) > 0)
  const max = rows.reduce((m, r) => (sum(r) > m ? sum(r) : m), 0n)
  const repl = d.replacement!
  return (
    <section className="fin-page__card" aria-labelledby="fin-repl">
      <div className="fin-page__head">
        <h2 id="fin-repl" title={h.replHelp}>{h.replTitle}</h2>
        <span>{h.thisYear} <b>{repl.thisYearKrw === undefined ? h.count(repl.thisYearCount) : won(repl.thisYearKrw)}</b></span>
        <span>{h.nextYear} <b>{repl.nextYearKrw === undefined ? h.count(repl.nextYearCount) : won(repl.nextYearKrw)}</b></span>
      </div>
      {rows.length === 0 ? <p className="fin-page__muted">{h.none}</p> : (
        <ul className="fin-page__bars">
          {rows.map((r) => {
            const total = sum(r)
            const whole = share(total, max) / 10
            const ty = BigInt(r.thisYear?.krw ?? '0')
            return (
              <li key={r.key}>
                <span className="fin-page__label">{r.label}</span>
                <span className="fin-page__track">
                  {/* 칸 안 글 "올해 n대" · "내년 n대" — 색만으로 가르지 않는다. 금액은 오른쪽 합과 표에 있다 */}
                  <span className="fin-page__stack" style={{ inlineSize: `${whole}%` }}>
                    {(r.thisYear?.count ?? 0) > 0 && (
                      <span className="fin-page__seg fin-page__seg--this" style={{ flexGrow: total > 0n ? Number((ty * 1000n) / total) || 1 : 1 }}>
                        {h.thisYear} {h.count(r.thisYear!.count)}
                      </span>
                    )}
                    {(r.nextYear?.count ?? 0) > 0 && (
                      <span className="fin-page__seg fin-page__seg--next" style={{ flexGrow: total > 0n ? Number(((total - ty) * 1000n) / total) || 1 : 1 }}>
                        {h.nextYear} {h.count(r.nextYear!.count)}
                      </span>
                    )}
                  </span>
                </span>
                <span className="fin-page__value">{r.thisYear?.krw === undefined ? h.none : won(total.toString())}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Table({ d, locale }: { d: HardwareFinanceDto; locale: string }) {
  const c = h.cols
  const money = (v: string | undefined) => (v === undefined ? h.none : won(v))
  return (
    <div className="fin-page__card fin-page__table-wrap fin-page__table-wrap--scroll" role="region" aria-label={h.tableLabel} tabIndex={0}>
      <table className="fin-page__table">
        <thead>
          <tr>
            <th scope="col">{c.category}</th>
            <th scope="col" className="num">{c.years}</th>
            <th scope="col" className="num">{c.count}</th>
            <th scope="col" className="num">{c.cost}</th>
            <th scope="col" className="num">{c.accumulated}</th>
            <th scope="col" className="num">{c.residual}</th>
            {d.replacement && <th scope="col" className="num">{c.thisYear}</th>}
            {d.replacement && <th scope="col" className="num">{c.nextYear}</th>}
          </tr>
        </thead>
        <tbody>
          {d.rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" data-label={c.category}>
                {/* 분류 + 내용연수 만료 "올해"(13-199 ①) */}
                {r.classIds.length > 0 ? <Link href={assetListHref(locale, { classId: r.classIds, eol: 'thisYear' })}>{r.label}</Link> : r.label}
              </th>
              <td className="num" data-label={c.years}>{r.years === null ? h.none : h.years(r.years)}</td>
              <td className="num" data-label={c.count}>{h.count(r.count)}</td>
              <td className="num" data-label={c.cost}>{money(r.costKrw)}</td>
              <td className="num" data-label={c.accumulated}>{money(r.accumulatedKrw)}</td>
              <td className="num" data-label={c.residual}>{money(r.residualKrw)}</td>
              {d.replacement && <td className="num" data-label={c.thisYear}>{cellText(r.thisYear)}</td>}
              {d.replacement && (
                <td className="num" data-label={c.nextYear}>
                  {/* 내년 칸 금액 — 분류 + 내용연수 만료 "내년"(13-199 ①). 내년에 끝나는 자산이 없으면 글만 */}
                  {r.classIds.length > 0 && (r.nextYear?.count ?? 0) > 0
                    ? <Link href={assetListHref(locale, { classId: r.classIds, eol: 'nextYear' })}>{cellText(r.nextYear)}</Link>
                    : cellText(r.nextYear)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
