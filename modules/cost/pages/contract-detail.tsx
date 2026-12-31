import type { ReactNode } from 'react'
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteContract, canManageCost } from '@/core/domain/auth/policy'
import { dayClass, daysLeftText, kstToday } from '@/core/domain/day'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { showDate, showDatesIn } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { SummaryBand, SummaryItem } from '@/core/ui/summary-band'
import { getContract, getContractCloud, listAccruals, listContractYears, listPayments } from '../service'
import { cloudText } from '@/core/locales/ko'
import type { ContractRowDto } from '../dto'
import { ko } from '../locales/ko'
import { changeText, renewable, renews } from '../rules'
import { ContractActions, ContractActionsScope, ContractConfirm } from './contract-actions'
import { PaymentBlock } from './payment-block'
import { ContractSecurityForm } from './contract-security-form'
import { AttachmentPanel } from '@/modules/lifecycle/ui'
import { amount, rate, won } from '@/core/domain/money-view'
import { assetHref, contractEditHref, contractHref, contractListHref, contractRenewHref, softwareHref } from '@/core/ui/links'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.contractDetailTitle }

export default async function ContractDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
  searchParams?: Promise<{ do?: string | string[] }>
}) {
  const ctx = await requireCtx()
  const sp = (await props.searchParams) ?? {}
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)

  const contract = await orNotFound(getContract(ctx, id))
  const [payments, accruals, years, cloud] = await orNotFound(Promise.all([
    listPayments(ctx, id),
    listAccruals(ctx, { contractId: id }),
    listContractYears(ctx, id),
    // 클라우드 사용료 자동 반영(03-flows 38 · 13-344 · 리뷰 R-288) — 연동 계정이 걸린 월간 계약만
    getContractCloud(ctx, id),
  ]))
  const canWrite = canManageCost(ctx)
  const canDelete = canDeleteContract(ctx)
  // 머리의 "갱신" 단추가 보이는가 — 연도별 비용의 빈 칸 문구도 이 단추가 있을 때만 "갱신 단추로 …" 를 잇는다(13-174 ⑥)
  const canRenew = canWrite && renewable(contract)
  // 보안 조항(03-flows 44) — 기능이 꺼졌거나 일회 구매면 null. ⋯ "보안 조항 기록" 은 `cost` 수정만
  const security = contract.security
  const canRecordSecurity = canWrite && security !== null
  const securing = canRecordSecurity && sp.do === 'security'

  const accruedTotal = accruals.reduce((a, r) => a + BigInt(r.amountKrw), 0n)
  const paidTotal = payments.reduce((a, r) => a + BigInt(r.amountKrw), 0n)
  const offRuleCount = accruals.filter((r) => r.offRule !== 'NONE').length

  return (
    <section className="contract">
      <p className="contract__crumb">
        <Link href={contractListHref(locale)}>{ko.contractTitle}</Link>
      </p>
      {/*
        해지 · 보관 · 삭제의 확인 칸은 머리 아래 본문 폭으로 연다(13-174 ③, 리뷰 R-85 나) — 머리의 단추와 칸이 한 상태를 나눈다.
        쓸 수 없는 사람에게는 단추도 칸도 없다
      */}
      <MaybeScope on={canWrite} locale={locale} contract={contract} canDelete={canDelete}
        paidPeriods={accruals.filter((a) => a.paymentId !== null).map((a) => a.period.slice(0, 7))}>
      <PageHead
        title={
          <>
            {contract.name}
            {contract.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
            {contract.archivedAt && <span className="tag tag--quiet">{ko.archived}</span>}
          </>
        }
        desc={contract.vendor ?? undefined}
        primary={canWrite ? (
          // 해지 · 보관 · 삭제는 확인 칸을 여는 단추라 더 보기(링크)에 넣지 못한다 — 수정 옆 제자리에 둔다
          <div className="contract__tools">
            {/* 갱신이 되는 계약이면 맨 앞에 "갱신"(13-166) — 앞 계약 값을 채운 등록 화면으로 */}
            {canRenew && (
              <Link className="btn" href={contractRenewHref(locale, id)}>
                {ko.renew}
              </Link>
            )}
            <Link className="btn btn--primary" href={contractEditHref(locale, id)}>
              {ko.edit}
            </Link>
            <ContractActions />
          </div>
        ) : undefined}
        more={canRecordSecurity ? [{ label: ko.securityRecord, href: `${contractHref(locale, id)}?do=security` }] : undefined}
      />
      {canWrite && <ContractConfirm />}
      </MaybeScope>
      {/* 머리 아래 회색 태그 "자동 반영 · AWS …9012" — title 마지막 수집 시각, 지난달을 읽지 못했으면 주황(screens 계약 13-344) */}
      {cloud && (
        <p className="contract__auto">
          <span className={cloud.failed ? 'tag tag--late' : 'tag tag--quiet'}
            title={cloud.lastOkAt ? cloudText.autoLinkedTitle(showDate(cloud.lastOkAt, { time: true })) : cloudText.noSync}>
            {cloudText.autoLinked(cloud.accountTail)}
          </span>
        </p>
      )}

      {/*
        정보 상자 하나(13-63 원칙 ④ · 13-120, 리뷰 R-47) — 사실 · 합계 · 결제 · 월 환산 · 계약서 첨부를 한 상자의 구획으로(예전 상자 다섯).
        변경 이력은 더하지 않는다(13-120 — 계약 이력은 새 기능)
      */}
      <section className="card info-box contract__info" aria-label={ko.contractInfoLabel}>
      <dl className="contract__facts">
        <div>
          <dt>{ko.colCycle}</dt>
          <dd>
            <span className={contract.cycle === 'ONETIME' ? 'tag tag--onetime' : 'tag tag--quiet'}>
              {ko.contractCycle[contract.cycle]}
            </span>
          </dd>
        </div>
        <div>
          <dt>{ko.colAmount}</dt>
          <dd className="contract__amount">
            {amount(contract.amount, contract.currency)}
          </dd>
        </div>
        {contract.currency !== 'KRW' && (
          <div>
            <dt>{ko.colFx}</dt>
            <dd>
              {contract.fxRate ? rate(contract.fxRate) : '—'}
              <span className="tag tag--quiet">
                {contract.fxAuto ? ko.fxAuto : ko.fxManual}
              </span>
              {contract.fxSource && <small className="contract__fx-src">{contract.fxSource}</small>}
            </dd>
          </div>
        )}
        <div>
          <dt>{ko.colPeriod}</dt>
          <dd className="nowrap">
            {showDate(contract.startDate)} ~ {showDate(contract.endDate)}
            {/* 해지한 계약은 해지일을 사실 구획에(13-174 ④, 리뷰 R-85 다) — 계약 기간을 끊은 날이라 기간 옆에 */}
            {contract.terminatedAt && (
              <span className="tag tag--warn">{ko.terminated} {showDate(contract.terminatedAt)}</span>
            )}
          </dd>
        </div>
        {/* 월 환산을 나누는 달 수(03-decisions 13-1) — 종료일과 따로 적는다 */}
        <div>
          <dt>{ko.fieldMonths}</dt>
          <dd className="num">{contract.months}</dd>
        </div>
        <div>
          <dt>{ko.colRenew}</dt>
          {/* 일회성은 갱신이 없다(03-decisions 13-151, 리뷰 R-63 나). 해지한 계약도 갱신일 · 남은 날을 그리지 않는다(13-174 ④) */}
          <dd className="nowrap">
            {renews(contract.cycle) && !contract.terminatedAt ? (
              <>
                {showDate(contract.renewDate ?? contract.endDate)}
                {contract.renewDays !== null && (
                  <span className={`dday ${dayClass(contract.renewDays)}`}>
                    {daysLeftText(ko.dayEvent.renew, contract.renewDays)}
                  </span>
                )}
                {contract.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
              </>
            ) : '—'}
          </dd>
        </div>
        {security && <SecurityFact contractId={id} security={security} />}
        <div>
          <dt>{ko.colTarget}</dt>
          <dd>
            {contract.targets.length === 0
              ? '—'
              : contract.targets.map((t) => (
                  <span key={`${t.kind}-${t.targetId}`} className="tag tag--quiet contract__target">
                    {/* 대상 → 그 상세(step-U 연결 이동 표). 지워진 대상은 이름이 비어 글자로 */}
                    {t.name
                      ? <Link href={t.kind === 'ASSET' ? assetHref(locale, t.targetId) : softwareHref(locale, t.targetId)}>{t.label}</Link>
                      : t.label}
                  </span>
                ))}
          </dd>
        </div>
      </dl>

      {/* 두 숫자를 나란히 — 요약 띠 한 줄(13-63, 예전 숫자 상자). 어느 쪽인지 이름을 붙이고 뜻을 바로 아래에 적는다 — 03-flows 13 */}
      <div className="contract__sums">
        <SummaryBand label={ko.contractSumsLabel}>
          <SummaryItem label={ko.paidLabel} value={won(paidTotal)} />
          {/* 금액 옆 "· n개월 합" — 이 값이 한 달 금액이 아니라 계약 기간 달마다 몫의 합임을 적는다. 일회성은 나눌 달이 없어 붙이지 않는다(13-238 ①) */}
          <SummaryItem
            label={ko.accruedLabel} value={won(accruedTotal)}
            unit={contract.cycle === 'ONETIME' ? undefined : ko.accruedMonths(contract.months)}
          />
        </SummaryBand>
        <p className="form-help">{ko.bothNote}</p>
      </div>

      <PaymentBlock
        locale={locale}
        contractId={id}
        currency={contract.currency}
        payments={payments}
        canWrite={canWrite}
        canDelete={canDelete}
      />

      <section className="contract__block">
        <h2>
          {ko.accrualTitle}
          <span className="count">{accruals.length}</span>
        </h2>
        {offRuleCount > 0 && <p className="contract__offrule-note">{ko.offRuleNote}</p>}
        {accruals.length === 0 ? (
          <p className="empty">{ko.accrualEmpty}</p>
        ) : (
          <ul className="accruals">
            {accruals.map((a) => (
              <li
                key={a.id}
                className={`accruals__cell${a.offRule !== 'NONE' ? ' is-offrule' : ''}${
                  a.cycle === 'ONETIME' ? ' is-onetime' : ''
                }`}
              >
                <span className="accruals__period">{showDate(a.period)}</span>
                <span className="accruals__amount num">{won(a.amountKrw)}</span>
                {/* 자동 수집이 넣은 달 — 회색 "자동"(title 수집 시각), 사람이 고치면 사라진다(13-342 ②) */}
                {a.autoAt && (
                  <span className="tag tag--quiet" title={cloudText.billAutoTitle(showDate(a.autoAt, { time: true }))}>{cloudText.billAuto}</span>
                )}
                {cloud?.failedPeriod === a.period && <span className="tag tag--late">{cloudText.billFailed}</span>}
                {/* 이번 달 추정 — 청구 통화 그대로, 합계 · 내보내기에 넣지 않는다(03-flows 38) */}
                {cloud?.estimate?.period === a.period && (
                  <span className="accruals__estimate" title={cloudText.billEstimateTitle}>
                    <span className="num">{amount(cloud.estimate.amount, cloud.estimate.currency)}</span>{' '}
                    <span className="tag tag--quiet">{cloudText.billEstimate}</span>
                  </span>
                )}
                {a.offRule !== 'NONE' && (
                  <span className="accruals__why">{ko.offRule[a.offRule]}</span>
                )}
                {/* 메모는 저장값(ISO) 그대로 — 보일 때만 날짜를 yyyy/mm/dd 로(13-174 ④) */}
                {a.note && <span className="accruals__note">{showDatesIn(a.note)}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/*
        연도별 비용(03-decisions 13-166 ③) — 갱신 사슬의 계약마다 한 줄, 오래된 것이 위. 금액은 원화에 주기 꼬리("/월" · "/년", 13-174 ⑤),
        전년 대비는 주기가 같은 바로 위 줄과 견준다. 사슬이 이 계약뿐이면 표 대신 한 줄 — "갱신 단추로 …" 는 단추가 보일 때만(13-174 ⑥). 표는 좁으면 가로로 밀리는 영역(키보드로도 밀리게 tabIndex)
      */}
      <section className="contract__block contract__years" aria-labelledby="years-title">
        <h2 id="years-title">{ko.yearsTitle}</h2>
        {years.length <= 1 ? (
          <p className="empty">{canRenew ? `${ko.yearsEmpty} ${ko.yearsEmptyRenew}` : ko.yearsEmpty}</p>
        ) : (
          <div className="table-scroll" role="region" aria-labelledby="years-title" tabIndex={0}>
            <table className="contract__years-table">
              <caption>{ko.yearsCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{ko.yearCols.year}</th>
                  <th scope="col">{ko.yearCols.period}</th>
                  <th scope="col" className="num">{ko.yearCols.amount}</th>
                  <th scope="col" className="num">{ko.yearCols.change}</th>
                </tr>
              </thead>
              <tbody>
                {years.map((y) => (
                  <tr key={y.id} aria-current={y.id === id ? 'true' : undefined}>
                    <th scope="row">
                      {/* 이 계약은 글자로, 다른 계약은 그 상세로 — 이름은 title 로 */}
                      {y.id === id
                        ? <>{y.year} <span className="tag tag--quiet">{ko.yearThis}</span></>
                        : <Link href={contractHref(locale, y.id)} title={y.name}>{y.year}</Link>}
                    </th>
                    <td className="nowrap">{showDate(y.startDate)} ~ {showDate(y.endDate)}</td>
                    <td className="num">{won(y.amountKrw)}{ko.perCycle[y.cycle]}</td>
                    <td className="num">{changeText(y.changePct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 계약서 첨부 — attachment 는 lifecycle 의 표라 그 ui 조각을 쓴다(step-8 "첨부 자리") */}
      <AttachmentPanel target={{ contractId: id }} />
      </section>
      {securing && <ContractSecurityForm contractId={id} today={kstToday()} closeHref={contractHref(locale, id)} />}
    </section>
  )
}

/**
 * 사실 구획 "보안 조항" 한 칸(03-flows 44 "표시") — "포함 · 2026/03/02 · 협약서"(협약서는 다운로드 링크). 없음만 주황, 해당 없음이면 사유를 title,
 * 이어받은 값이면 title "앞 계약에서 이어받음". 기록이 없으면 "기록 없음"(무채색)
 */
function SecurityFact({ contractId, security }: { contractId: string; security: NonNullable<ContractRowDto['security']> }) {
  const r = security.record
  if (!r) {
    return (
      <div>
        <dt>{ko.securityLabel}</dt>
        <dd className="contract__security">{ko.securityUnrecorded}</dd>
      </div>
    )
  }
  const title = [r.inherited ? ko.securityInherited : null, r.result === 'NOT_NEEDED' ? r.memo : null].filter(Boolean).join(' · ') || undefined
  return (
    <div>
      <dt>{ko.securityLabel}</dt>
      <dd className="contract__security nowrap" title={title}>
        <span className={r.result === 'NONE' ? 'contract__security-val is-warn' : 'contract__security-val'}>{ko.securityResult[r.result]}</span>
        {' · '}{showDate(r.checkedOn)}
        {r.filename && (
          <>{' · '}<a href={`/api/cost/contracts/${contractId}/security/${r.id}`} download title={r.filename}>{ko.securityFile}</a></>
        )}
      </dd>
    </div>
  )
}

/** 쓸 수 있는 사람에게만 단추 · 확인 칸의 상태를 둔다 — 아니면 감싸지 않는다 */
function MaybeScope({
  on, locale, contract, canDelete, paidPeriods, children,
}: {
  on: boolean
  locale: string
  contract: ContractRowDto
  canDelete: boolean
  /** 결제가 붙은 달(YYYY-MM) — 해지 창 열두 달 막대의 ✓(리뷰 R-305) */
  paidPeriods: string[]
  children: ReactNode
}) {
  if (!on) return <>{children}</>
  return <ContractActionsScope locale={locale} contract={contract} canDelete={canDelete} paidPeriods={paidPeriods}>{children}</ContractActionsScope>
}
