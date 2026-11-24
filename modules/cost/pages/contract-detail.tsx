import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteContract, canManageCost } from '@/core/domain/auth/policy'
import { dayClass, dayText } from '@/core/domain/day'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { getContract, listAccruals, listPayments } from '../service'
import { ko } from '../locales/ko'
import { ContractActions } from './contract-actions'
import { PaymentBlock } from './payment-block'
import { AttachmentPanel } from '@/modules/lifecycle/ui'
import { amount, rate, won } from '@/core/domain/money-view'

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
      <header className="contract__head">
        <div>
          <p className="contract__crumb">
            <Link href={`/${locale}/contracts`}>{ko.contractTitle}</Link>
          </p>
          <h1>
            {contract.name}
            {contract.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
            {contract.archivedAt && <span className="tag tag--quiet">{ko.archived}</span>}
          </h1>
          <p className="contract__vendor">{contract.vendor ?? '—'}</p>
        </div>
        {canWrite && (
          <div className="contract__tools">
            <Link className="btn" href={`/${locale}/contracts/${id}/edit`}>
              {ko.edit}
            </Link>
            <ContractActions locale={locale} contract={contract} canDelete={canDelete} />
          </div>
        )}
      </header>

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
            {contract.startDate} ~ {contract.endDate}
          </dd>
        </div>
        <div>
          <dt>{ko.colRenew}</dt>
          <dd className="nowrap">
            {contract.renewDate ?? contract.endDate}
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
                    {t.label}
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
                <span className="accruals__period">{a.period}</span>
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
