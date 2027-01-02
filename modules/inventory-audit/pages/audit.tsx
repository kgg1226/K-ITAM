import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canRunAudit } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { kstToday } from '@/core/domain/day'
import { pageParam } from '@/core/domain/page-range'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { Pager } from '@/core/ui/pager'
import { AUDIT_PAGE_SIZE, AUDIT_PAGE_SIZES, findOpenAuditRound, findPastAuditRound, listAuditRounds } from '../service'
import type { AuditItemDto, AuditPageDto } from '../dto'
import { ko } from '../locales/ko'
import { auditAtOf } from '../rules'
import { AuditNoForm, CheckButton, OpenRoundForm } from './audit-actions'
import { AuditCols, AuditRowHead, KeepAuditAt, OpenRoundBoard } from './audit-table'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.auditTitle }

/**
 * 실사(03-flows 9). 열린 회차가 있으면 대상 목록과 확인, 없으면 "회차 열기".
 * 닫힌 회차의 유예 중·조사 대상 항목은 아래에 계속 보인다 — 유예 중에도 확인할 수 있다.
 * 표는 쪽을 나눈다(screens/inventory-audit "페이지 나눔", 리뷰 R-380) — `page` · `size`, 지난 회차 전체 보기는 `round`.
 */
export default async function AuditPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ pending?: string; page?: string; size?: string; round?: string; at?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const onlyPending = q.pending === '1'
  const ask = { page: pageParam(q.page), size: Number(q.size) || undefined }
  const path = `/${locale}/audit`
  const run = canRunAudit(ctx)
  // 정렬 기준 시각 — 화면을 연 시각. 쪽 이동에는 같은 값을 들고 가고, 메뉴 · 필터로 들어오면 새 시각이다(screens/inventory-audit "자동 확인", 리뷰 R-435)
  const at = auditAtOf(q.at, new Date())
  const atKeep = onlyPending ? undefined : at.toISOString()

  // "전체 n대 보기" — 그 회차의 미확인 · 조사 대상 표만 연다
  if (q.round) {
    const one = await orNotFound(findPastAuditRound(ctx, q.round, ask))
    if (!one) notFound()
    return (
      <section className="audit">
        <Tabs items={tabsOf(ctx, '/audit')} current="/audit" locale={locale} />
        <PageHead title={ko.auditTitle} desc={ko.auditHelp} />
        <PastFull round={one} run={run} locale={locale} path={path} size={q.size} />
      </section>
    )
  }

  const [open, past] = await orNotFound(Promise.all([findOpenAuditRound(ctx, { ...ask, onlyPending, at }), listAuditRounds(ctx)]))
  // 공용계정 접근자 확인은 계정 모듈 화면에서 한다 — 메뉴에 있을 때만 길을 보여 준다(규칙 3·4).
  const shared = tabsOf(ctx, '/accounts/shared').find((n) => n.href === '/accounts/shared')
  const sizeKeep = open && open.range && ask.size && AUDIT_PAGE_SIZES.includes(ask.size as never) && ask.size !== AUDIT_PAGE_SIZE ? String(ask.size) : undefined
  const keep = { pending: onlyPending ? '1' : undefined, size: sizeKeep, at: atKeep }
  const pageHref = (p: number) => {
    const s = new URLSearchParams()
    if (onlyPending) s.set('pending', '1')
    if (sizeKeep) s.set('size', sizeKeep)
    if (atKeep) s.set('at', atKeep)
    if (p > 1) s.set('page', String(p))
    const t = s.toString()
    return t ? `${path}?${t}` : path
  }

  return (
    <section className="audit">
      <Tabs items={tabsOf(ctx, '/audit')} current="/audit" locale={locale} />
      <PageHead title={ko.auditTitle} desc={ko.auditHelp} />

      {!open ? (
        <div className="card audit__empty">
          <p>{ko.auditNoRound}</p>
          {run && <OpenRoundForm defaultName={ko.auditNameDefault(kstToday().slice(0, 4))} />}
        </div>
      ) : (
        <OpenRoundBoard
          snapshot={`${open.id}-${open.version}-${open.checked}-${open.range.page}-${open.range.to - open.range.from}-${onlyPending}`}
          roundId={open.id} name={open.name} version={open.version} total={open.total} excluded={open.excluded} excludedLost={open.excludedLost} auto={open.auto} checked={open.checked} pending={open.pending}
          items={open.items} onlyPending={onlyPending} run={run} locale={locale} page={open.range.page} prevHref={pageHref(open.range.page - 1)}
          shared={shared && (
            <p className="form-help">
              {ko.auditShared} — <Link href={`/${locale}${shared.href}`}>{ko.auditSharedLink}</Link>
            </p>
          )}
          // 자산 앞에 서서 번호로 확인한다(03-flows 9 "자산번호로 확인", 13-180) — 현재 쪽에 없는 자산도 확인한다
          noForm={<>{atKeep && <KeepAuditAt at={atKeep} />}{run && <AuditNoForm />}</>}
          filter={(
            // 필터를 바꾸면 1쪽부터(쪽 번호를 들고 가지 않는다)
            <nav className="audit__filter">
              <Link href={sizeKeep ? `${path}?size=${sizeKeep}` : path} aria-current={!onlyPending ? 'page' : undefined}>{ko.filterAll}</Link>
              <Link href={`${path}?pending=1${sizeKeep ? `&size=${sizeKeep}` : ''}`} aria-current={onlyPending ? 'page' : undefined}>{ko.auditOnlyPending}</Link>
            </nav>
          )}
          pager={<Pager path={path} range={open.range} total={open.shown} keep={keep} sizes={AUDIT_PAGE_SIZES} size={sizeOr(ask.size)} defaultSize={AUDIT_PAGE_SIZE} />}
        />
      )}

      {/* 지난 회차는 닫은 회차가 있을 때만(13-63 원칙 ③, 리뷰 R-47) — 예전에는 "지난 회차가 없습니다." 를 늘 그렸다 */}
      {past.length > 0 && <h2 className="audit__sub">{ko.auditPast}</h2>}
      {past.map((r) => (
        <div key={r.id} className="audit__past">
          <p><b>{r.name}</b> <span className="form-help">{showDate(r.closedAt)} · {ko.auditProgress(r.checked, r.total)} · {ko.auditPastLine(r.missing, r.escalated)}</span></p>
          {r.items.length > 0 && <PastTable name={r.name} items={r.items} run={run} locale={locale} />}
          {r.more && <p><Link href={`${path}?round=${r.id}`}>{ko.auditPastAll(r.missing + r.escalated)}</Link></p>}
        </div>
      ))}
    </section>
  )
}

const sizeOr = (size: number | undefined) => (size && AUDIT_PAGE_SIZES.includes(size as never) ? size : AUDIT_PAGE_SIZE)

/** 지난 회차 하나의 미확인 · 조사 대상 전체 — 표 머리 "{회차} · 미확인" 과 [닫기], 열린 회차와 같은 쪽 이동 */
function PastFull({ round, run, locale, path, size }: { round: AuditPageDto; run: boolean; locale: string; path: string; size?: string }) {
  const n = Number(size)
  const sizeKeep = AUDIT_PAGE_SIZES.includes(n as never) && n !== AUDIT_PAGE_SIZE ? String(n) : undefined
  return (
    <div className="audit__past">
      <div className="audit__bar">
        <b>{ko.auditPastHead(round.name)}</b>
        <Link className="btn" href={path}>{ko.auditPastClose}</Link>
      </div>
      <PastTable name={round.name} items={round.items} run={run} locale={locale} />
      <Pager path={path} range={round.range} total={round.shown} keep={{ round: round.id, size: sizeKeep }} sizes={AUDIT_PAGE_SIZES} size={sizeOr(n)} defaultSize={AUDIT_PAGE_SIZE} />
    </div>
  )
}

/** 지난 회차 표 — 유예 중이면 남은 날과 [확인], 조사 대상이면 보안 사고 화면으로 */
function PastTable({ name, items, run, locale }: { name: string; items: AuditItemDto[]; run: boolean; locale: string }) {
  return (
    <div className="table-scroll" role="region" aria-label={name} tabIndex={0}>
      <table className="audit__table">
        <AuditCols />
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <AuditRowHead item={i} locale={locale} />
              <td>
                {i.status === 'MISSING' ? (
                  <>
                    <span className="tag tag--warn">{ko.auditGraceLeft(i.graceDaysLeft ?? 0)}</span>
                    {run && <CheckButton itemId={i.id} />}
                  </>
                ) : i.verdict ? (
                  // 판정이 끝난 조사 대상 — 결과를 흐린 글자 링크로(screens/inventory-audit "폐기한 자산과 판정이 끝난 자산", 13-428)
                  <Link className="audit__verdict" href={`/${locale}/incidents`}>{ko.auditVerdict[i.verdict]}</Link>
                ) : (
                  <Link href={`/${locale}/incidents`}>{ko.auditStatus[i.status]} — {ko.auditToIncidents}</Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
