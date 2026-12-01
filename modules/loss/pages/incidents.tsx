import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canJudgeLoss } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { listIncidents } from '../service'
import type { IncidentRowDto } from '../dto'
import { ko } from '../locales/ko'
import { JudgeForm } from './judge-form'
import { assetHref, personHref } from '@/core/ui/links'

/**
 * 분실 처리 — 확인 2: 관리자 판정(03-flows 8). 판정을 기다리는 것이 위, 분실 확정이 아래.
 * 체크리스트는 상태를 저장하지 않는다 — 판정 사유에 무엇을 했는지 적는다.
 */
export default async function IncidentsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const { awaiting, lost, recent } = await orNotFound(listIncidents(ctx))
  // 목록은 loss 조회, 판정 · 되찾음 단추는 loss 수정(05-questions U3-9)
  const judge = canJudgeLoss(ctx)

  const cause = (r: IncidentRowDto) =>
    r.incidentStatus === 'INVESTIGATING' && !r.reportNote ? ko.lossAuditCause : (r.reportNote ?? '—')

  return (
    <section className="incidents">
      <Tabs items={tabsOf(ctx, '/incidents')} current="/incidents" locale={locale} />
      <PageHead title={ko.lossTitle} desc={ko.lossHelp} />

      <div className="incidents__check card">
        <h2>{ko.checklistTitle}</h2>
        <ol>{ko.checklist.map((c) => <li key={c}>{c}</li>)}</ol>
      </div>

      <h2 className="incidents__sub">{ko.lossAwaiting} <span className="count">{awaiting.length}</span></h2>
      {awaiting.length === 0 ? <p className="empty">{ko.lossAwaitingEmpty}</p> : (
        <div className="table-scroll">
          <table className="incidents__table">
            <thead>
              <tr><th>{ko.lossColAsset}</th><th>{ko.colStatus}</th><th>{ko.lossColCause}</th><th>{ko.lossColActions}</th></tr>
            </thead>
            <tbody>
              {awaiting.map((r) => (
                <tr key={r.assetId}>
                  <td>
                    <Link href={assetHref(locale, r.assetId)} className="mono">{r.assetNo}</Link>
                    <span className="incidents__name">{r.name}</span>
                    <span className="form-help">{r.holderId && r.holderName ? <Link href={personHref(locale, r.holderId)}>{r.holderName}</Link> : (r.holderName ?? '—')}</span>
                    {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다. 읽는 순서는 이름 다음, 표 칸이라 사용자 아래 줄 */}
                    {r.holderSub && <PersonSub {...r.holderSub} locale={locale} />}
                    {r.highConfidentiality && <span className="tag tag--warn">{ko.lossHighC}</span>}
                  </td>
                  <td><span className={`chip chip--${r.incidentStatus.toLowerCase()}`}>{ko.incidentStatus[r.incidentStatus]}</span></td>
                  <td>{cause(r)}{r.reportedAt && <span className="form-help"> {showDate(r.reportedAt)}</span>}</td>
                  <td>{judge ? <JudgeForm assetId={r.assetId} version={r.version} mode="judge" /> : '—'}</td>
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
                <span className="num">{showDate(e.at)}</span> · <Link className="mono" href={assetHref(locale, e.assetId)}>{e.assetNo}</Link> · {ko.lossEvent[e.type]}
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
