import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar } from '@/core/ui/filter-bar'
import { StatusFilter } from '@/core/ui/status-filter'
import { CheckMenu } from '@/core/ui/check-menu'
import { filterSentence, passes, pickMany, pickOp, queryText, type QueryValue } from '@/core/domain/multi-filter'
import { showDate } from '@/core/ui/date'
import { orNotFound } from '@/core/http/page-guard'
import { canManageCost } from '@/core/domain/auth/policy'
import { RENEW_SOON_DAYS, dayClass, daysLeftText } from '@/core/domain/day'
import { WorkCondition } from '@/core/ui/work-condition'
import { countUnlinkedCloudAccounts, listContracts, listRenewals, securityFeatureOn } from '../service'
import {
  SECURITY_STATUSES, contractButtons, renewable, renews, securityLive, securityNeedsCheck, type ContractButton, type SecurityStatus,
} from '../rules'
import type { ContractCycle, ContractRowDto } from '../dto'
import { ko } from '../locales/ko'
import { cloudText } from '@/core/locales/ko'
import { amount, rate } from '@/core/domain/money-view'
import { contractHref, contractListHref, contractNewHref } from '@/core/ui/links'
import { RenewLink } from './renew-link'
import { Pager } from '@/core/ui/pager'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageParam, pageRange, sizeParam } from '@/core/domain/page-range'

const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

/**
 * 필터 버튼(03-decisions 13-5) — 전체(값 없음, 보관 제외) · 진행 중 · 90일 안 갱신 · 해지 · 보관. 기능 `vendor-security` 가 켜지면 끝에
 * "보안 조항 확인 필요"(03-flows 44 "필터" · 리뷰 R-275 — 유효 계약 중 없음 · 기록 없음 · 일반 조항만)
 */
type ListButton = ContractButton | 'security'
const BASE_BUTTONS: ListButton[] = ['live', 'renew', 'terminated', 'archived']

/** 화면에 보일 보안 조항 결과 — 칸이 없는 계약(기능 꺼짐 · 일회 구매)은 null */
const securityStatus = (c: ContractRowDto): SecurityStatus | null => (c.security ? c.security.record?.result ?? 'UNRECORDED' : null)

/** 필터 버튼 · 주기는 여럿 고른다(R-36) — 버튼 줄은 겹칠 수 있어(진행 중 · 90일 안 갱신) 묶음 `stateOp`, 주기는 늘 OR. `security` 는 점검 "보기 →" 의 주소 조건(13-356) */
type Query = { cycle?: QueryValue; q?: string; state?: QueryValue; stateOp?: QueryValue; security?: QueryValue; page?: string; size?: string }

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.contractTitle }

export default async function ContractListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/contracts')
  const { locale } = await props.params
  const raw = await props.searchParams
  // 글자 조건은 공용 함수로 읽는다 — 같은 이름이 여럿이면 첫 값, 널 문자 제거(13-425 ④ · 리뷰 R-382)
  const q = { ...raw, q: queryText(raw.q) }
  const securityOn = securityFeatureOn(ctx)
  const BUTTONS: ListButton[] = securityOn ? [...BASE_BUTTONS, 'security'] : BASE_BUTTONS
  const states = pickMany(q.state, BUTTONS)
  // 결과로 거른 주소 조건(03-flows 44 "결과로 거른 주소") — 화면 필터 칸에는 없고 결과 문장 · "필터 해제" 로만 보인다
  const secQ = Array.isArray(q.security) ? q.security[0] : q.security
  const secCond = securityOn && secQ && (SECURITY_STATUSES as readonly string[]).includes(secQ) ? secQ as SecurityStatus : null
  const stateOp = pickOp(q.stateOp, true)
  const cycles = pickMany(q.cycle, CYCLES)

  // 갱신 목록을 함께 읽어 맨 위에 둔다. 지난 것이 섞여 있고 그것이 먼저 온다.
  // 비용 권한이 없으면 service 가 NotFound 를 던진다. 잡지 않으면 500 이다.
  // 보관까지 함께 읽어 버튼으로 가른다 — 목록과 건수가 같은 줄(주기 · 검색으로 거른 것)에서 나온다(같은 조건 · 같은 권한)
  const [all, renewals, unlinked] = await orNotFound(Promise.all([
    listContracts(ctx, {
      cycles,
      q: q.q?.trim() || undefined,
      includeArchived: true,
    }),
    listRenewals(ctx, RENEW_SOON_DAYS),
    // 연결할 계약이 없는 클라우드 계정(13-344 · 리뷰 R-288) — 0 이면 줄을 그리지 않는다
    countUnlinkedCloudAccounts(),
  ]))
  const secNeeds = (c: ContractRowDto) => { const s = securityStatus(c); return s !== null && securityLive(c) && securityNeedsCheck(s) }
  const bucket = new Map(all.map((c): [string, ListButton[]] => [c.id, [...contractButtons(c), ...(secNeeds(c) ? ['security' as const] : [])]]))
  // 주소 조건 — 유효 계약 중 그 결과(이어받은 값 포함). 버튼 건수도 이 조건을 적용해 센다 — 적용하지 않으면 버튼의 수와 클릭한 결과가
  // 다르다(filter-keep-0101 2절, 13-439 · 리뷰 R-400: 보안 조항 기록 없음 505건에서 "진행 중" 이 507건이었다)
  const base = secCond ? all.filter((c) => securityLive(c) && securityStatus(c) === secCond) : all
  // "전체" 는 보관을 뺀다 — 보관한 계약은 목록에서 치운 것이다(03-flows 12). 보관은 "보관" 버튼으로 본다
  const inAll = (id: string) => !bucket.get(id)!.includes('archived')
  // 여러 개 고르기(13-7) — 고른 것이 없으면 "전체"(보관 제외), 있으면 한 줄 안 OR(기본) · AND
  const rows = base.filter((c) => (states.length === 0 ? inAll(c.id) : passes(states, stateOp, (b) => bucket.get(c.id)!.includes(b))))
  // 페이지 이동(13-13 · 리뷰 R-353) — 건수 · 정렬 · 필터는 전체(`rows`)에, 표는 한 페이지만. 필터 링크는 `page` 를 들고 가지 않아 1페이지부터
  const size = sizeParam(q.size, LIST_PAGE_SIZES, LIST_PAGE_SIZE)
  const range = pageRange(rows.length, size, pageParam(q.page))
  const pageRows = rows.slice(range.skip, range.skip + size)
  // 건수 선택은 필터를 바꿔도 유지한다(기본값이면 주소에서 뺀다)
  const sizeKeep = size === LIST_PAGE_SIZE ? undefined : String(size)
  const buttonLabel: Record<ListButton, string> = {
    live: ko.filterLive, renew: ko.filterRenewWithin, terminated: ko.terminated, archived: ko.archived, security: ko.contractSecurityFilter,
  }
  const secLabel = (s: SecurityStatus) => (s === 'UNRECORDED' ? ko.securityUnrecorded : ko.securityResult[s])

  // 결과 문장(13-7) — 표 위 한 줄, 고른 조건을 AND · OR 그대로
  const sentence = filterSentence([
    { labels: states.map((b) => buttonLabel[b]), op: stateOp },
    { subject: ko.sentenceCycle, labels: cycles.map((c) => ko.contractCycle[c]), op: 'or' },
    { subject: ko.sentenceSearch, labels: q.q?.trim() ? [`"${q.q.trim()}"`] : [], op: 'or' },
  ], rows.length)

  const canWrite = canManageCost(ctx)
  const overdue = renewals.filter((r) => r.overdue)

  return (
    <section className="contracts">
      <Tabs items={tabs} current="/contracts" locale={locale} />
      <PageHead
        title={ko.contractTitle}
        desc={ko.contractHelp}
        primary={canWrite ? <Link className="btn btn--primary" href={contractNewHref(locale)}>{ko.addContract}</Link> : undefined}
      />

      {renewals.length > 0 && (
        <aside className={`contracts__renew${overdue.length > 0 ? ' contracts__renew--late' : ''}`}>
          <h2>
            {ko.renewSoon}
            <span className="contracts__renew-count">{renewals.length}</span>
          </h2>
          <ul>
            {renewals.slice(0, 8).map((r) => (
              <li key={r.contractId}>
                <Link id={`soon-${r.contractId}-name`} href={contractHref(locale, r.contractId)}>{r.name}</Link>
                <span className={`dday ${r.overdue ? 'd3' : dayClass(r.days)}`}>
                  {daysLeftText(ko.dayEvent.renew, r.days)}
                </span>
                <span className="contracts__renew-on">{showDate(r.on)}</span>
                {r.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
                {/* 갱신 — 앞 계약 값을 채운 등록 화면(13-166). 갱신 목록은 일회성 · 해지를 이미 뺐다 */}
                {canWrite && <RenewLink locale={locale} contractId={r.contractId} id={`soon-${r.contractId}-renew`} nameId={`soon-${r.contractId}-name`} />}
              </li>
            ))}
          </ul>
          {overdue.length > 0 && <p className="contracts__renew-note">{ko.overdueNote}</p>}
        </aside>
      )}

      {/*
        필터 줄(13-118) — 필터 버튼(13-5) · 주기 · 검색을 한 줄에. 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1).
        720px 아래에서는 주기를 "거르기 n" 으로 접는다 — 고른 것이 있으면 펼친 채
      */}
      <FilterBar
        label={ko.contractTitle}
        buttons={(
          <StatusFilter
            path={contractListHref(locale)} param="state" selected={states} op={stateOp} overlappable label={ko.contractTitle}
            keep={{ cycle: cycles, q: q.q, security: secCond ?? undefined, size: sizeKeep }}
            items={[
              { value: null, label: ko.filterAll, count: base.filter((c) => inAll(c.id)).length },
              ...BUTTONS.map((b) => ({ value: b, label: buttonLabel[b], count: base.filter((c) => bucket.get(c.id)!.includes(b)).length })),
            ]}
          />
        )}
        // 폼에 칸이 없는 주소 조건(`security`)도 숨은 칸으로 들고 간다 — 주기 · 검색을 바꿔도 풀리지 않게(filter-keep-0101 2절)
        keep={{ state: states, stateOp: states.length > 0 && stateOp === 'and' ? 'and' : undefined, security: secCond ?? undefined, size: sizeKeep }}
        picked={cycles.length > 0 ? 1 : 0}
        end={unlinked > 0 ? (
          <Link href={`${contractListHref(locale)}?cycle=MONTHLY`}>{cloudText.unlinked(unlinked)}</Link>
        ) : undefined}
        search={(
          <div>
            <label htmlFor="q">{ko.search}</label>
            <input id="q" name="q" type="search" defaultValue={q.q ?? ''} placeholder={ko.searchHint} />
          </div>
        )}
      >
        <CheckMenu name="cycle" label={ko.colCycle} allLabel={ko.filterAll} selected={cycles}
          options={CYCLES.map((c) => ({ value: c, label: ko.contractCycle[c] }))} />
      </FilterBar>

      {/* 주소 조건이 걸리면 그 조건을 결과 문장에 적고 "필터 해제"(13-356 ③) — 조건 해제는 주소 조건만 풀고 버튼 · 주기 · 검색은 그대로 */}
      {secCond ? (() => {
        const keep = new URLSearchParams()
        for (const s of states) keep.append('state', s)
        if (states.length > 0 && stateOp === 'and') keep.set('stateOp', 'and')
        for (const c of cycles) keep.append('cycle', c)
        if (q.q?.trim()) keep.set('q', q.q.trim())
        if (sizeKeep) keep.set('size', sizeKeep)
        const cond = filterSentence([
          { subject: `${ko.securityLabel}:`, labels: [secLabel(secCond)], op: 'or' },
          { labels: states.map((b) => buttonLabel[b]), op: stateOp },
          { subject: ko.sentenceCycle, labels: cycles.map((c) => ko.contractCycle[c]), op: 'or' },
          { subject: ko.sentenceSearch, labels: q.q?.trim() ? [`"${q.q.trim()}"`] : [], op: 'or' },
        ], rows.length)!
        return <WorkCondition text={cond} clearHref={`${contractListHref(locale)}${keep.size ? `?${keep}` : ''}`} />
      })() : sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}

      {rows.length === 0 ? (
        <p className="empty">{ko.contractEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="contracts__table">
            <thead>
              <tr>
                <th>{ko.colContract}</th>
                <th>{ko.colVendor}</th>
                <th>{ko.colCycle}</th>
                <th className="num">{ko.colAmount}</th>
                <th>{ko.colPeriod}</th>
                <th>{ko.colRenew}</th>
                <th>{ko.colTarget}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((c) => (
                <tr key={c.id} className={c.archivedAt ? 'is-archived' : undefined}>
                  {/* 말줄임하는 칸은 전체 글을 title 로(리뷰 R-63 라) */}
                  <td title={c.name}>
                    <Link id={`row-${c.id}-name`} href={contractHref(locale, c.id)}>{c.name}</Link>
                    {c.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
                    {c.archivedAt && <span className="tag tag--quiet">{ko.archived}</span>}
                    {/* 보안 조항(03-flows 44 "목록 태그") — 유효 계약 중 포함 · 해당 없음이 아닌 것. 없음은 주황, 기록 없음 · 일반 조항만은 무채색 */}
                    {secNeeds(c) && (() => {
                      const s = securityStatus(c)!
                      return <span className={s === 'NONE' ? 'tag tag--late' : 'tag tag--quiet'} title={ko.securityLabel}>{secLabel(s)}</span>
                    })()}
                  </td>
                  <td title={c.vendor ?? undefined}>{c.vendor ?? '—'}</td>
                  <td>
                    <span className={c.cycle === 'ONETIME' ? 'tag tag--onetime' : 'tag tag--quiet'}>
                      {ko.contractCycle[c.cycle]}
                    </span>
                  </td>
                  <td className="num">
                    {amount(c.amount, c.currency)}
                    {c.currency !== 'KRW' && c.fxRate && (
                      <small className="contracts__fx">
                        × {rate(c.fxRate)}
                      </small>
                    )}
                  </td>
                  <td className="nowrap">
                    {showDate(c.startDate)} ~ {showDate(c.endDate)}
                  </td>
                  {/* 일회성 · 해지한 계약은 갱신이 없다(03-decisions 13-151 · 13-174 ④, 리뷰 R-63 나 · R-85 다) */}
                  <td className="nowrap">
                    {renews(c.cycle) && !c.terminatedAt ? (
                      <>
                        {showDate(c.renewDate ?? c.endDate)}
                        {c.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
                        {/* "90일 안 갱신" 줄에 갱신(13-166) — 해지 · 보관은 그 버튼에 들지 않는다 */}
                        {canWrite && renewable(c) && bucket.get(c.id)!.includes('renew') && (
                          <RenewLink locale={locale} contractId={c.id} id={`row-${c.id}-renew`} nameId={`row-${c.id}-name`} />
                        )}
                      </>
                    ) : '—'}
                  </td>
                  <td title={c.targets.length === 0 ? undefined : c.targets.map((t) => t.label).join(', ')}>
                    {c.targets.length === 0
                      ? '—'
                      : c.targets.map((t) => t.label).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {/* 페이지 이동 · 건수 선택(13-13 · 리뷰 R-353) — 필터 버튼 건수와 결과 문장은 페이지와 관계없이 전체다 */}
      {rows.length > 0 && (
        <Pager
          path={contractListHref(locale)} range={range} total={rows.length}
          keep={{
            state: states, stateOp: states.length > 0 && stateOp === 'and' ? 'and' : undefined, cycle: cycles, q: q.q?.trim() || undefined,
            security: secCond ?? undefined, size: sizeKeep,
          }}
          sizes={LIST_PAGE_SIZES} size={size} defaultSize={LIST_PAGE_SIZE}
        />
      )}
    </section>
  )
}
