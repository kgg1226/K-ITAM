import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canRunAudit } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { kstToday } from '@/core/domain/day'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { findOpenAuditRound, listAuditRounds } from '../service'
import { ko } from '../locales/ko'
import { assetHref, personHref } from '@/core/ui/links'
import { AuditControls, CheckButton, OpenRoundForm } from './audit-actions'

/**
 * 실사(03-flows 9). 열린 회차가 있으면 대상 목록과 확인, 없으면 "회차 열기".
 * 닫힌 회차의 유예 중·조사 대상 항목은 아래에 계속 보인다 — 유예 중에도 확인할 수 있다.
 */
export default async function AuditPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ pending?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const onlyPending = (await props.searchParams).pending === '1'
  const [open, past] = await orNotFound(Promise.all([findOpenAuditRound(ctx), listAuditRounds(ctx)]))
  // 공용계정 접근자 확인은 계정 모듈 화면에서 한다 — 메뉴에 있을 때만 길을 보여 준다(규칙 3·4).
  const shared = tabsOf(ctx, '/accounts/shared').find((n) => n.href === '/accounts/shared')
  // 회차 · 결과는 asset 조회, 열기 · 확인 · 마감은 asset 수정(05-questions U3-9)
  const run = canRunAudit(ctx)
  const items = open ? (onlyPending ? open.items.filter((i) => i.status === 'PENDING') : open.items) : []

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
        <>
          <div className="audit__bar">
            <div>
              <b>{open.name}</b>
              <span className="audit__progress num">{ko.auditProgress(open.checked, open.total)}</span>
            </div>
            {run && <AuditControls roundId={open.id} version={open.version} pending={open.pending} />}
          </div>
          {shared && (
            <p className="form-help">
              {ko.auditShared} — <Link href={`/${locale}${shared.href}`}>{ko.auditSharedLink}</Link>
            </p>
          )}
          {open.pending === 0 && <p className="field-done">{ko.auditDone}</p>}
          <nav className="audit__filter">
            <Link href={`/${locale}/audit`} aria-current={!onlyPending ? 'page' : undefined}>{ko.filterAll}</Link>
            <Link href={`/${locale}/audit?pending=1`} aria-current={onlyPending ? 'page' : undefined}>{ko.auditOnlyPending}</Link>
          </nav>
          <div className="table-scroll">
            <table className="audit__table">
              <thead><tr><th>{ko.auditColAsset}</th><th>{ko.colHolder}</th><th>{ko.auditColStatus}</th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className={`audit__row--${i.status.toLowerCase()}`}>
                    <td><Link className="mono" href={assetHref(locale, i.assetId)}>{i.assetNo}</Link> <span>{i.name}</span></td>
                    <td>
                      {i.holderId && i.holderName ? <Link href={personHref(locale, i.holderId)}>{i.holderName}</Link> : (i.holderName ?? '—')}
                      {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 표 칸이라 이름 아래 둘째 줄 */}
                      {i.holderSub && <PersonSub {...i.holderSub} locale={locale} />}
                    </td>
                    <td>
                      {i.status === 'PENDING' ? (run ? <CheckButton itemId={i.id} /> : <span className="tag">{ko.auditStatus[i.status]}</span>) : (
                        <span className="tag">{ko.auditStatus[i.status]}{i.checkedAt && ` · ${showDate(i.checkedAt)}`}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* 지난 회차는 닫은 회차가 있을 때만(13-63 원칙 ③, 리뷰 R-47) — 예전에는 "지난 회차가 없습니다." 를 늘 그렸다 */}
      {past.length > 0 && <h2 className="audit__sub">{ko.auditPast}</h2>}
      {past.map((r) => (
        <div key={r.id} className="audit__past">
          <p><b>{r.name}</b> <span className="form-help">{showDate(r.closedAt)} · {ko.auditProgress(r.checked, r.total)} · {ko.auditPastLine(r.missing, r.escalated)}</span></p>
          {r.items.length > 0 && (
            <div className="table-scroll">
              <table className="audit__table">
                <tbody>
                  {r.items.map((i) => (
                    <tr key={i.id}>
                      <td><Link className="mono" href={assetHref(locale, i.assetId)}>{i.assetNo}</Link> <span>{i.name}</span></td>
                      <td>
                        {i.holderId && i.holderName ? <Link href={personHref(locale, i.holderId)}>{i.holderName}</Link> : (i.holderName ?? '—')}
                        {i.holderSub && <PersonSub {...i.holderSub} locale={locale} />}
                      </td>
                      <td>
                        {i.status === 'MISSING' ? (
                          <>
                            <span className="tag tag--warn">{ko.auditGraceLeft(i.graceDaysLeft ?? 0)}</span>
                            {run && <CheckButton itemId={i.id} />}
                          </>
                        ) : (
                          <Link href={`/${locale}/incidents`}>{ko.auditStatus[i.status]} — {ko.auditToIncidents}</Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </section>
  )
}
