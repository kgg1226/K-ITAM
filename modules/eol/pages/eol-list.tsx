import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { SummaryBand, SummaryItem } from '@/core/ui/summary-band'
import { canManageEol } from '@/core/domain/auth/policy'
import { listEolAssets, listHwSupport } from '../service'
import Link from 'next/link'
import { ko } from '../locales/ko'
import { assetHref, personHref } from '@/core/ui/links'
import { ConfirmButton, HwEditor } from './eol-actions'

/**
 * 보안 지원 종료 목록. 조회는 전사 공개, 확인과 하드웨어 등록은 관리자만(07-permissions).
 *
 * **릴리스를 앞세운다** — `Windows 11 24H2` 가 주 표시이고 에디션은 보조다(03-flows 7).
 */
export default async function EolListPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const tabs = tabsOf(ctx, '/eol')
  const [{ rows, summary }, hw] = await Promise.all([listEolAssets(ctx), listHwSupport(ctx)])
  const canManage = canManageEol(ctx)

  return (
    <section className="eol-page">
      <Tabs items={tabs} current="/eol" locale={locale} />
      <PageHead title={ko.title} desc={ko.help} />

      {/* 요약 띠(13-63) — 교체 · 업그레이드 · 보류 건수와 수집일(예전 숫자 상자). 수집일은 숫자가 아니라 단서다 — 오래되면 사람이 알아차려야 한다(05-operations) */}
      <SummaryBand label={ko.statsLabel}>
        <SummaryItem label={ko.eolVerdict.REPLACE} value={summary.replace} />
        <SummaryItem label={ko.eolVerdict.UPGRADE} value={summary.upgrade} />
        <SummaryItem label={ko.eolVerdict.HOLD} value={summary.hold} />
        <SummaryItem label={ko.fetchedLabel} value={summary.fetchedOn ? showDate(summary.fetchedOn) : ko.notFetchedShort} />
      </SummaryBand>

      {summary.shown < summary.total && (
        <p className="eol__warn">{ko.limited(summary.shown, summary.total)}</p>
      )}

      {/* 판정하지 못한 자산. 목록에 올리지 않으므로 여기서 세어 알린다. */}
      {summary.notCollected > 0 && (
        <p className="eol__warn">{ko.notCollectedCount(summary.notCollected, summary.fetchedOn)}</p>
      )}

      {rows.length === 0 ? (
        <p className="eol__empty">{summary.shown === 0 ? ko.noOs : ko.empty}</p>
      ) : (
        <div className="table-scroll">
          <table className="eol">
            <thead>
              <tr>
                <th>{ko.colAsset}</th>
                <th>{ko.colHolder}</th>
                <th>{ko.colOs}</th>
                <th>{ko.colEol}</th>
                <th>{ko.colVerdict}</th>
                <th>{ko.colMaxOs}</th>
                <th className="eol__act-col">{ko.colConfirm}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.assetId} className={`v-${r.verdict.toLowerCase()}`}>
                  <td>
                    <Link className="eol__no" href={assetHref(locale, r.assetId)}>{r.assetNo}</Link>
                    <span className="eol__name">{r.name}</span>
                  </td>
                  <td className="eol__holder">
                    {r.holderId && r.holderName ? <Link href={personHref(locale, r.holderId)}>{r.holderName}</Link> : (r.holderName ?? '—')}
                    {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 표 칸이라 이름 아래 둘째 줄 */}
                    {r.holderSub && <PersonSub {...r.holderSub} locale={locale} />}
                  </td>
                  <td>
                    {/* 릴리스가 주 표시. 라벨에 에디션이 함께 들어 있다. */}
                    <span className="eol__os">{r.osLabel}</span>
                    {r.editionGuessed && (
                      <span className="eol__tag" title={ko.editionGuessedHelp}>
                        {ko.editionGuessed}
                      </span>
                    )}
                    {r.notCollected && (
                      <span className="eol__tag" title={ko.notCollectedHelp}>
                        {ko.notCollected}
                      </span>
                    )}
                  </td>
                  <td className="eol__date">
                    {showDate(r.eolDate)}
                    {r.daysPast !== null && (
                      <span className="eol__days">{ko.daysPast(r.daysPast)}</span>
                    )}
                  </td>
                  <td>
                    <span className={`eol__verdict v-${r.verdict.toLowerCase()}`}>
                      {ko.eolVerdict[r.verdict]}
                    </span>
                    {r.verdict === 'HOLD' && (
                      <span className="eol__hint">{ko.holdHelp}</span>
                    )}
                  </td>
                  <td className="eol__maxos">
                    {r.maxOs ?? '—'}
                    {r.model && <span className="eol__model">{r.model}</span>}
                  </td>
                  <td className="eol__act-col">
                    {r.confirmedAt && !r.needsRecheck ? (
                      <span className="eol__done">{ko.confirmed(showDate(r.confirmedAt, { time: false }))}</span>
                    ) : (
                      <>
                        {r.needsRecheck && (
                          <span className="eol__tag" title={ko.needsRecheckHelp}>
                            {ko.needsRecheck}
                          </span>
                        )}
                        {canManage && r.verdict !== 'HOLD' && (
                          <ConfirmButton assetId={r.assetId} policyLink={r.policyLink} />
                        )}
                      </>
                    )}
                    {!canManage && r.policyLink && (
                      <a className="eol__doc" href={r.policyLink} target="_blank" rel="noreferrer">
                        {ko.policyDoc}
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="eol__hw">
        <header>
          <h2>{ko.hwTitle}</h2>
          <p>{ko.hwHelp}</p>
        </header>
        <HwEditor rows={hw} canManage={canManage} />
      </section>
    </section>
  )
}
