import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar } from '@/core/ui/filter-bar'
import { assetHref, personHref } from '@/core/ui/links'
import { listViolations } from '../service'
import type { ViolationRowDto } from '../dto'
import { VIOLATION_KINDS, violationKindOf } from '../rules'
import { ko } from '../locales/ko'
import { ViolationActionDialog } from './violation-form'

/**
 * 조치 필요 — 자산 화면의 탭(03-flows 46, 03-decisions 13-325 ① · 리뷰 R-277, 기준 그림 violation-action-1222 1안).
 * 기준 일수가 지나도 풀리지 않은 보안 위반을 오래된 순으로, 아래 접힌 "최근 처리". 위반 탐지 · 해소는 수집 작업이 한다 — 이 화면은 조치만 받는다.
 */
export default async function ViolationsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ kind?: string | string[] }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const kind = violationKindOf((await props.searchParams).kind)
  const v = await orNotFound(listViolations(ctx, { kind }))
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

      <FilterBar label={w.title} picked={kind ? 1 : 0}>
        <div>
          <label htmlFor="kind">{w.colKind}</label>
          <select id="kind" name="kind" defaultValue={kind ?? ''}>
            <option value="">{ko.kindAll}</option>
            {VIOLATION_KINDS.map((k) => <option key={k} value={k}>{ko.violationKind[k]}</option>)}
          </select>
        </div>
      </FilterBar>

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
                <tr><th>{w.colKind}</th><th>{w.colTarget}</th><th>{w.colDetected}</th><th>{w.colClosed}</th><th>{w.colAction}</th></tr>
              </thead>
              <tbody>
                {v.recent.map((r) => (
                  <tr key={r.id}>
                    <td>{kindTag(r.kind)}</td>
                    <td>{targetOf(r)}</td>
                    <td className="num">{showDate(r.detectedOn)}</td>
                    <td>{w.closed[r.closed!.how]} · <span className="num">{short(r.closed!.on)}</span></td>
                    <td>{actionOf(r)}</td>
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
