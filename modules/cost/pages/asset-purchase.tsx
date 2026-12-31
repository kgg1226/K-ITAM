import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { getAssetPurchaseInfo } from '../service'
import { ko } from '../locales/ko'
import { PurchaseForm } from './purchase-form'
import { contractHref } from '@/core/ui/links'

const d = ko.dash

/**
 * 자산 상세 — 구매 정보(screens.md "자산 상세", 03-decisions 7-3). 연동한 구매 계약이 있으면 "계약 연동" 과 계약 이름 ·
 * 나눈 대수 · "계약 보기", 없으면 "개별 입력". `cost` 수정이면 값 줄 끝의 "수정" · "입력" 으로 입력 칸을 연다(13-407 ②).
 * `cost.purchase` 가 숨김이면 아무것도 그리지 않는다.
 */
export default async function AssetPurchase({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const p = await getAssetPurchaseInfo(ctx, subjectId)
  if (!p) return null
  const value = p.source === 'NONE' ? (
    <span className="purchase__none tnum">—</span>
  ) : (
    <>
      <span className="purchase__value">{[p.day ? showDate(p.day) : null, p.amountKrw ? won(p.amountKrw) : null].filter(Boolean).join(' · ')}</span>{' '}
      <span className="tag">{p.source === 'CONTRACT' ? d.linked : d.manual}</span>
      {p.contracts.map((c) => (
        <span key={c.id} className="purchase__contract">
          {' '}{d.linkedSplit(c.name, c.assets)} · <Link href={contractHref(locale, c.id)}>{d.seeContract}</Link>
        </span>
      ))}
    </>
  )
  // 값은 한 줄만(13-407 ②) — 수정할 수 있으면 줄 끝의 "수정" · "입력" 으로 입력 칸을 연다. 권한이 없거나 계약 연동이면 값 줄만
  return (
    <section className="card purchase" aria-labelledby="purchase-title">
      <h2 id="purchase-title">{d.purchaseTitle}</h2>
      {p.canEdit && p.manual ? (
        <PurchaseForm assetId={p.assetId} version={p.version} price={p.manual.price} day={p.manual.day} empty={p.source === 'NONE'}>
          {value}
        </PurchaseForm>
      ) : (
        <dl>
          <dt>{d.purchaseDayPrice}</dt>
          <dd>{value}</dd>
        </dl>
      )}
    </section>
  )
}
