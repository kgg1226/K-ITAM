import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { WorkCondition } from '@/core/ui/work-condition'
import { isRealDay } from '@/core/domain/day'
import { rangeWords, workSentence } from '@/core/domain/segregation'
import { assetHref, personHref } from '@/core/ui/links'
import { listViolations } from '../service'
import type { ViolationRowDto } from '../dto'
import { violationKindOf } from '../rules'
import { ko } from '../locales/ko'
import { ViolationActionDialog } from './violation-form'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.violation.title }

/**
 * 조치 필요 — 자산 화면의 탭(03-flows 46, 03-decisions 13-325 ① · 리뷰 R-277, 기준 그림 violation-action-1222 1안).
 * 기준 일수가 지나도 풀리지 않은 보안 위반을 오래된 순으로, 아래 접힌 "최근 처리". 위반 탐지 · 해소는 수집 작업이 한다 — 이 화면은 조치만 받는다.
 */
export default async function ViolationsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ kind?: string | string[]; from?: string; to?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  // 주소 조건(13-360 ④) — 화면 필터 칸은 없다. 반기 완료 창 종류별 "보기 →" 가 종류 + 탐지일 범위를 건다
  const kind = violationKindOf(q.kind)
  const day = (d: unknown) => (typeof d === 'string' && isRealDay(d) ? d : null)
  const from = kind ? day(q.from) : null
  const to = kind ? day(q.to) : null
  const okRange = from && to ? from <= to : true
  const v = await orNotFound(listViolations(ctx, { kind, from: okRange ? from : null, to: okRange ? to : null }))
  const range = kind && okRange ? rangeWords(from ?? undefined, to ?? undefined) : null
  const w = ko.violation
  const short = (d: string) => d.slice(5).replace('-', '/')
  const kindTag = (k: string) => <span className="tag incidents__kind">{ko.violationKind[k]}</span>
  const targetOf = (r: ViolationRowDto) => {
    const t = r.target
    if (t.type === 'asset') {
      return (
        <>
          <Link href={assetHref(locale, t.assetId)} className="mono">{t.assetNo}</Link>
          {t.holderName && <> · {t.holderId ? <Link href={personHref(locale, t.holderId)}>{t.holderName}</Link> : t.holderName}</>}
        </>
      )
    }
    return (
      <>
        <Link href={personHref(locale, t.personId)}>{t.name}</Link>
        {t.reasons.length > 0 && <> · <span className="form-help">{t.reasons.map((x) => w.reason[x]).join(' · ')}</span></>}
      </>
    )
  }
  const targetText = (r: ViolationRowDto) => (r.target.type === 'asset' ? [r.target.assetNo, r.target.holderName].filter(Boolean).join(' · ') : r.target.name)
  const actionOf = (r: ViolationRowDto) =>
    r.action ? <span title={r.memo ?? undefined}>{ko.violationAction[r.action]} · <span className="num">{short(r.actionOn!)}</span></span> : w.none

  return (
    <section className="incidents violations">
      <Tabs items={tabsOf(ctx, '/violations')} current="/violations" locale={locale} />
      <PageHead title={w.title} />

      {kind && (
        <WorkCondition text={workSentence(ko.violationKind[kind]!, range, v.open.length + v.recent.length)} title={range?.title} clearHref={`/${locale}/violations`} />
      )}

      <h2 className="incidents__sub" id="open" title={w.daysTitle(v.days)}>{w.open} <span className="count">{v.open.length}</span></h2>
      {v.open.length === 0 ? <p className="empty">{w.empty}</p> : (
        <div className="table-scroll">
          <table className="incidents__table violations__table">
            <thead>
              <tr>
                <th>{w.colKind}</th><th>{w.colTarget}</th><th>{w.colDetected}</th><th className="num">{w.colDays}</th><th>{w.colAction}</th>
                {v.canAct && <th><span className="sr-only">{w.record}</span></th>}
              </tr>
            </thead>
            <tbody>
              {v.open.map((r) => (
                <tr key={r.id}>
                  <td>{kindTag(r.kind)}</td>
                  <td>{targetOf(r)}</td>
                  <td className="num">{showDate(r.detectedOn)}</td>
                  {/* 조치가 없을 때만 경과 숫자 주황(디자인 합의 — violation-action-survey 6절) */}
                  <td className={r.action ? 'num' : 'num violations__late'}>{w.days(r.days)}</td>
                  <td>{actionOf(r)}</td>
                  {v.canAct && (
                    <td>
                      <ViolationActionDialog id={r.id} title={w.dialogTitle(ko.violationKind[r.kind]!, targetText(r))} detectedOn={r.detectedOn} today={v.today}
                        current={{ action: r.action, actionOn: r.actionOn, memo: r.memo }} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {v.recent.length > 0 && (
        <details className="incidents__recent">
          <summary>{w.recent} <span className="count">{v.recent.length}</span></summary>
          <div className="table-scroll">
            <table className="incidents__table violations__table">
              <thead>
                <tr>
                  <th>{w.colKind}</th><th>{w.colTarget}</th><th>{w.colDetected}</th><th>{w.colClosed}</th><th>{w.colAction}</th>
                  {v.canAct && <th><span className="sr-only">{w.record}</span></th>}
                </tr>
              </thead>
              <tbody>
                {v.recent.map((r) => (
                  <tr key={r.id}>
                    <td>{kindTag(r.kind)}</td>
                    <td>{targetOf(r)}</td>
                    <td className="num">{showDate(r.detectedOn)}</td>
                    {/* 해당 없음 사유는 처리 칸 title — 태그 · 색을 더하지 않는다(13-360 ③) */}
                    <td title={r.closed!.how === 'NOT_APPLICABLE' ? r.memo ?? undefined : undefined}>
                      {w.closed[r.closed!.how]} · <span className="num">{short(r.closed!.on)}</span>
                    </td>
                    <td>{actionOf(r)}</td>
                    {v.canAct && (
                      <td>
                        {/* 해당 없음 줄만 다시 기록 — 다른 조치면 탭으로 돌아온다(13-360 ②). 해소된 줄은 기록하지 않는다 */}
                        {r.closed!.how === 'NOT_APPLICABLE' && (
                          <ViolationActionDialog id={r.id} title={w.dialogTitle(ko.violationKind[r.kind]!, targetText(r))} detectedOn={r.detectedOn} today={v.today}
                            current={{ action: r.action, actionOn: r.actionOn, memo: r.memo }} />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  )
}
