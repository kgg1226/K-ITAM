import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { canManageEol } from '@/core/domain/auth/policy'
import { listEolAssets, listHwSupport } from '../service'
import Link from 'next/link'
import { ko } from '../locales/ko'
import { assetHref, assetListHref, personHref } from '@/core/ui/links'
import { ConfirmButton, HwEditor } from './eol-actions'
import { reasonLine } from '../rules'
import { osEditionText } from '@/core/locales/ko'
import { listOsChoices } from '@/core/app/eol'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.title }

/**
 * 보안 지원 종료 목록. 조회는 전사 공개, 확인과 하드웨어 등록은 관리자만(07-permissions).
 *
 * **릴리스를 앞세운다** — `Windows 11 24H2` 가 주 표시이고 에디션은 보조다(03-flows 7).
 */
export default async function EolListPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const tabs = tabsOf(ctx, '/eol')
  // OS 선택지(13-450 · 리뷰 R-420) — 자산 등록과 같은 조회 함수. 설치 가능한 최신 OS 의 등록 칸이 쓴다
  const [{ rows, summary }, hw, osChoices] = await Promise.all([listEolAssets(ctx), listHwSupport(ctx), listOsChoices()])
  const canManage = canManageEol(ctx)

  return (
    <section className="eol-page">
      <Tabs items={tabs} current="/eol" locale={locale} />
      <PageHead title={ko.title} />

      {/* 요약 칸 넷(13-193 ②) — 교체 · 업그레이드 · 보류 건수와 마지막 수집. 한 줄에 숫자를 섞지 않는다. 이름 위 · 값 아래.
          판정 보류가 1 이상이면 그 칸만 노란 바탕(이름이 뜻을 말한다 — 색만이 아니다). 수집일은 숫자가 아니라 단서다 — 오래되면 사람이 알아차려야 한다(05-operations) */}
      <section aria-label={ko.statsLabel}>
      <dl className="eol-stats">
        <div className="eol-stats__cell"><dt>{ko.eolVerdict.REPLACE}</dt><dd>{ko.statCount(summary.replace)}</dd></div>
        <div className="eol-stats__cell"><dt>{ko.eolVerdict.UPGRADE}</dt><dd>{ko.statCount(summary.upgrade)}</dd></div>
        <div className={summary.hold > 0 ? 'eol-stats__cell eol-stats__cell--hold' : 'eol-stats__cell'}>
          <dt>{ko.eolVerdict.HOLD}</dt><dd>{ko.statCount(summary.hold)}</dd>
        </div>
        <div className="eol-stats__cell"><dt>{ko.fetchedLabel}</dt><dd>{summary.fetchedOn ? showDate(summary.fetchedOn) : ko.notFetchedShort}</dd></div>
      </dl>
      </section>

      {summary.shown < summary.total && (
        <p className="eol__warn">{ko.limited(summary.shown, summary.total)}</p>
      )}

      {/* 판정하지 못한 자산. 목록에 올리지 않으므로 여기서 세어 알린다. */}
      {summary.notCollected > 0 && (
        <p className="eol__warn">{ko.notCollectedCount(summary.notCollected, summary.fetchedOn)}</p>
      )}
      {/* OS 상세 버전이 없는 자산(screens/eol "OS 상세 버전이 없는 자산", 13-444 · R-414) — 건수가 자산 목록 링크. 0대이면 없다 */}
      {summary.osDetailNone > 0 && (
        <p className="eol__detail-none">
          {ko.osDetailNone}{' '}
          <Link className="num" href={assetListHref(locale, { osDetail: 'none' })}>{ko.osDetailNoneCount(summary.osDetailNone)}</Link>
        </p>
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
                    {/* 릴리스가 주 표시, 에디션은 이름 아래 보조 글자 · macOS 별칭은 title(screens/eol "OS 표기") */}
                    <span className="eol__os" title={r.osAlias ?? undefined}>{r.osLabel}</span>
                    {r.osEditionKind && <span className="eol__edition">{osEditionText[r.osEditionKind]}</span>}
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
                    {/* 출처는 판정 글의 title 로만 — 태그를 붙이지 않는다(13-366 ③). 연동이 Intune 이 아니면 title 없음 */}
                    <span
                      className={`eol__verdict v-${r.verdict.toLowerCase()}`}
                      title={r.source === 'DEVICE' && r.sourceDay ? ko.sourceDevice(showDate(r.sourceDay)) : r.source === 'MODEL' ? ko.sourceModel : undefined}
                    >
                      {ko.eolVerdict[r.verdict]}
                    </span>
                    {(() => {
                      // 기기 값 "기기 교체" 의 불가 이유 — 둘째 줄에 항상, 둘을 넘으면 "외 n", 전체는 title
                      const why = reasonLine(r.reasons.map((k) => ko.upgradeReason[k]), ko.reasonMore)
                      return why && <span className="eol__reason" title={why.full}>{why.line}</span>
                    })()}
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
                          <span className="eol__tag" title={r.recheckVerdict ? ko.needsRecheckVerdictHelp : ko.needsRecheckHelp}>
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
          <h2 title={ko.hwHelp}>{ko.hwTitle}</h2>
        </header>
        <HwEditor rows={hw} canManage={canManage} osChoices={osChoices} />
      </section>
    </section>
  )
}
