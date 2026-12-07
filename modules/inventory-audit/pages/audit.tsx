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
import { AuditControls, AuditNoForm, CheckButton, OpenRoundForm } from './audit-actions'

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
          {/* 자산 앞에 서서 번호로 확인한다(03-flows 9 "자산번호로 확인", 13-180) — 표와 줄 끝 "확인" 은 그대로 */}
          {run && <AuditNoForm />}
          {open.pending === 0 && <p className="field-done">{ko.auditDone}</p>}
          <nav className="audit__filter">
            <Link href={`/${locale}/audit`} aria-current={!onlyPending ? 'page' : undefined}>{ko.filterAll}</Link>
            <Link href={`/${locale}/audit?pending=1`} aria-current={onlyPending ? 'page' : undefined}>{ko.auditOnlyPending}</Link>
          </nav>
          {/* 긴 이름이 표를 밀지 않는다(리뷰 R-80 가 — R-77 나와 같은 꼴). 자산번호 · 확인 칸은 정한 폭, 이름 · 사용자는 한 줄 말줄임과
              title(전체 글은 누르면 자산 · 임직원 상세). 좁은 화면은 감싸개가 가로로 스크롤한다 — 키보드로도 밀 수 있게 초점을 받는다 */}
          <div className="table-scroll" role="region" aria-label={open.name} tabIndex={0}>
            <table className="audit__table">
              <AuditCols />
              <thead>
                <tr>
                  <th scope="col">{ko.auditColNo}</th><th scope="col">{ko.auditColAsset}</th>
                  <th scope="col">{ko.colHolder}</th><th scope="col">{ko.auditColStatus}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className={`audit__row--${i.status.toLowerCase()}`}>
                    <td className="audit__no"><Link className="mono" href={assetHref(locale, i.assetId)}>{i.assetNo}</Link></td>
                    <td className="audit__clip" title={i.name}>{i.name}</td>
                    <td className="audit__clip" title={i.holderName ?? undefined}>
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
            <div className="table-scroll" role="region" aria-label={r.name} tabIndex={0}>
              <table className="audit__table">
                <AuditCols />
                <tbody>
                  {r.items.map((i) => (
                    <tr key={i.id}>
                      <td className="audit__no"><Link className="mono" href={assetHref(locale, i.assetId)}>{i.assetNo}</Link></td>
                      <td className="audit__clip" title={i.name}>{i.name}</td>
                      <td className="audit__clip" title={i.holderName ?? undefined}>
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

/** 열 폭 — 자산번호 · 확인은 정한 폭, 이름 · 사용자가 남은 폭을 나눈다. 머리 줄이 없는 지난 회차 표도 같은 폭이다(`table-layout: fixed`). */
function AuditCols() {
  return (
    <colgroup>
      <col className="audit__col-no" />
      <col />
      <col />
      <col className="audit__col-check" />
    </colgroup>
  )
}
