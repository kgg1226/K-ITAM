import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteContract, canManageCost } from '@/core/domain/auth/policy'
import { dayClass, dayText } from '@/core/domain/day'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { getContract, listAccruals, listPayments } from '../service'
import { ko } from '../locales/ko'
import { ContractActions } from './contract-actions'
import { PaymentBlock } from './payment-block'
import { AttachmentPanel } from '@/modules/lifecycle/ui'
import { amount, rate, won } from '@/core/domain/money-view'
import { assetHref, contractEditHref, contractListHref, softwareHref } from '@/core/ui/links'

export default async function ContractDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)

  const contract = await orNotFound(getContract(ctx, id))
  const [payments, accruals] = await orNotFound(Promise.all([
    listPayments(ctx, id),
    listAccruals(ctx, { contractId: id }),
  ]))
  const canWrite = canManageCost(ctx)
  const canDelete = canDeleteContract(ctx)

  const accruedTotal = accruals.reduce((a, r) => a + BigInt(r.amountKrw), 0n)
  const paidTotal = payments.reduce((a, r) => a + BigInt(r.amountKrw), 0n)
  const offRuleCount = accruals.filter((r) => r.offRule !== 'NONE').length

  return (
    <section className="contract">
      <p className="contract__crumb">
        <Link href={contractListHref(locale)}>{ko.contractTitle}</Link>
      </p>
      <PageHead
        title={
          <>
            {contract.name}
            {contract.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
            {contract.archivedAt && <span className="tag tag--quiet">{ko.archived}</span>}
          </>
        }
        desc={contract.vendor ?? '—'}
        primary={canWrite ? (
          // 해지 · 보관 · 삭제는 확인 칸을 여는 단추라 더 보기(링크)에 넣지 못한다 — 수정 옆 제자리에 둔다
          <div className="contract__tools">
            <Link className="btn btn--primary" href={contractEditHref(locale, id)}>
              {ko.edit}
            </Link>
            <ContractActions locale={locale} contract={contract} canDelete={canDelete} />
          </div>
        ) : undefined}
      />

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
          </dd>
        </div>
        {/* 월 환산을 나누는 달 수(03-decisions 13-1) — 종료일과 따로 적는다 */}
        <div>
          <dt>{ko.fieldMonths}</dt>
          <dd className="num">{contract.months}</dd>
        </div>
        <div>
          <dt>{ko.colRenew}</dt>
          <dd className="nowrap">
            {showDate(contract.renewDate ?? contract.endDate)}
            {contract.renewDays !== null && (
              <span className={`dday ${dayClass(contract.renewDays)}`}>
                {contract.renewDays < 0
                  ? `${ko.overdue} ${-contract.renewDays}${ko.daysUnit}`
                  : dayText(contract.renewDays)}
              </span>
            )}
            {contract.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
          </dd>
        </div>
        <div>
          <dt>{ko.colTarget}</dt>
          <dd>
            {contract.targets.length === 0
              ? '—'
              : contract.targets.map((t) => (
                  <span key={`${t.kind}-${t.targetId}`} className="tag tag--quiet">
                    {/* 대상 → 그 상세(step-U 연결 이동 표). 지워진 대상은 이름이 비어 글자로 */}
                    {t.name
                      ? <Link href={t.kind === 'ASSET' ? assetHref(locale, t.targetId) : softwareHref(locale, t.targetId)}>{t.label}</Link>
                      : t.label}
                  </span>
                ))}
          </dd>
        </div>
      </dl>

      {/* 두 숫자를 나란히 둔다. 어느 쪽인지 이름을 붙인다 — 03-flows 13. */}
      <div className="contract__sums">
        <div>
          <span>{ko.paidLabel}</span>
          <b className="num">{won(paidTotal)}</b>
        </div>
        <div>
          <span>{ko.accruedLabel}</span>
          <b className="num">{won(accruedTotal)}</b>
        </div>
        <p>{ko.bothNote}</p>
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
                {a.offRule !== 'NONE' && (
                  <span className="accruals__why">{ko.offRule[a.offRule]}</span>
                )}
                {a.note && <span className="accruals__note">{a.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 계약서 첨부 — attachment 는 lifecycle 의 표라 그 ui 조각을 쓴다(step-8 "첨부 자리") */}
      <AttachmentPanel target={{ contractId: id }} />
    </section>
  )
}
