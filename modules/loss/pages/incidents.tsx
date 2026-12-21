import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canJudgeLoss } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { FilterBar } from '@/core/ui/filter-bar'
import { listIncidents } from '../service'
import type { IncidentRowDto } from '../dto'
import { INCIDENT_KINDS, kindFilterOf } from '../rules'
import { ko } from '../locales/ko'
import { JudgeForm } from './judge-form'
import { assetHref, personHref } from '@/core/ui/links'

/**
 * 보안 사고 — 확인 2: 관리자 판정(03-flows 8, 03-decisions 13-286 · 리뷰 R-240). 판정을 기다리는 것이 위, 분실 확정이 아래.
 * 확인 항목은 행마다 그 종류의 것이고 상태를 저장하지 않는다 — 판정 사유에 무엇을 했는지 적는다.
 */
export default async function IncidentsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ kind?: string | string[] }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const kind = kindFilterOf((await props.searchParams).kind)
  const { awaiting, lost, recent, year } = await orNotFound(listIncidents(ctx, { kind }))
  // 목록은 loss 조회, 판정 · 되찾음 단추는 loss 수정(05-questions U3-9)
  const judge = canJudgeLoss(ctx)

  const cause = (r: IncidentRowDto) =>
    r.incidentStatus === 'INVESTIGATING' && !r.reportNote ? ko.lossAuditCause : (r.reportNote ?? '—')
  // 판정 대기 칩 — 분실은 상태 말(분실 의심 · 조사 중), 다른 종류는 "판정 대기". 색은 같다(디자인 합의)
  const statusWord = (r: IncidentRowDto) => (r.kind === 'LOSS' ? ko.incidentStatus[r.incidentStatus] : ko.incidentAwaiting)
  const kindTag = (k: string) => <span className="tag incidents__kind">{ko.incidentKind[k]}</span>

  return (
    <section className="incidents">
      <Tabs items={tabsOf(ctx, '/incidents')} current="/incidents" locale={locale} />
      <PageHead title={ko.lossTitle} />
      {/* 값 줄 — 올해 종류별 신고 건수, 0 인 종류는 뺀다(screens "보안 사고"). 설명은 title 로 */}
      <p className="incidents__year" title={ko.yearTitle}>
        {[ko.yearLine(year.year), ...(year.counts.length === 0 ? [ko.yearNone] : year.counts.map((c) => `${ko.incidentKind[c.kind]} ${c.n}`))].join(' · ')}
      </p>

      <FilterBar label={ko.lossTitle} picked={kind ? 1 : 0}>
        <div>
          <label htmlFor="kind">{ko.lossColKind}</label>
          <select id="kind" name="kind" defaultValue={kind ?? ''}>
            <option value="">{ko.kindAll}</option>
            {INCIDENT_KINDS.map((k) => <option key={k} value={k}>{ko.incidentKind[k]}</option>)}
          </select>
        </div>
      </FilterBar>

      <h2 className="incidents__sub" id="awaiting">{ko.lossAwaiting} <span className="count">{awaiting.length}</span></h2>
      {awaiting.length === 0 ? <p className="empty">{ko.lossAwaitingEmpty}</p> : (
        <div className="table-scroll">
          <table className="incidents__table">
            <thead>
              <tr><th>{ko.lossColKind}</th><th>{ko.lossColAsset}</th><th>{ko.colStatus}</th><th>{ko.lossColCause}</th><th>{ko.lossColActions}</th></tr>
            </thead>
            <tbody>
              {awaiting.map((r) => (
                <tr key={r.assetId}>
                  <td>{kindTag(r.kind)}</td>
                  <td>
                    <Link href={assetHref(locale, r.assetId)} className="mono">{r.assetNo}</Link>
                    <span className="incidents__name">{r.name}</span>
                    <span className="form-help">{r.holderId && r.holderName ? <Link href={personHref(locale, r.holderId)}>{r.holderName}</Link> : (r.holderName ?? '—')}</span>
                    {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다. 읽는 순서는 이름 다음, 표 칸이라 사용자 아래 줄 */}
                    {r.holderSub && <PersonSub {...r.holderSub} locale={locale} />}
                    {r.highConfidentiality && <span className="tag tag--warn">{ko.lossHighC}</span>}
                  </td>
                  <td><span className={`chip chip--${r.incidentStatus.toLowerCase()}`}>{statusWord(r)}</span></td>
                  <td>{cause(r)}{r.reportedAt && <span className="form-help"> {showDate(r.reportedAt)}</span>}</td>
                  <td>
                    {/* 그 종류의 확인 항목 — 기본 접힘, 상태를 저장하지 않는다(03-flows 8 "확인 항목") */}
                    <details className="incidents__checks">
                      <summary>{ko.checksTitle(ko.checklist[r.kind]!.length)}</summary>
                      <ol>{ko.checklist[r.kind]!.map((c) => <li key={c}>{c}</li>)}</ol>
                    </details>
                    {judge ? <JudgeForm assetId={r.assetId} version={r.version} mode={r.kind === 'LOSS' ? 'judge' : 'judge-other'} /> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="incidents__sub">{ko.lossLostTitle} <span className="count">{lost.length}</span></h2>
      {lost.length === 0 ? <p className="empty">{ko.lossLostEmpty}</p> : (
        <div className="table-scroll">
          <table className="incidents__table">
            <tbody>
              {lost.map((r) => (
                <tr key={r.assetId}>
                  <td>
                    <Link href={assetHref(locale, r.assetId)} className="mono">{r.assetNo}</Link>
                    <span className="incidents__name">{r.name}</span>
                  </td>
                  <td>{judge ? <JudgeForm assetId={r.assetId} version={r.version} mode="recover" /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recent.length > 0 && (
        <details className="incidents__recent">
          <summary>{ko.lossRecent} <span className="count">{recent.length}</span></summary>
          <ul>
            {recent.map((e) => (
              <li key={e.id}>
                {kindTag(e.kind)} <span className="num">{showDate(e.at)}</span> · <Link className="mono" href={assetHref(locale, e.assetId)}>{e.assetNo}</Link> · {ko.lossEvent[e.type]}
                {' · '}{e.actor ?? ko.lossSystem}
                {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이어진 임직원이 있는 수행자만 */}
                {e.actorSub && <PersonSub {...e.actorSub} locale={locale} />}
                {e.note && <> — {e.note}</>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
