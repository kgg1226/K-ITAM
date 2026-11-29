import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { PageHead } from '@/core/ui/page-head'
import { getReportTarget } from '../service'
import { ko } from '../locales/ko'
import { ReportForm } from './report-form'
import Link from 'next/link'
import { assetHref, personHref } from '@/core/ui/links'

/**
 * 분실 신고 — 확인 1: 사용자 재확인(03-flows 8). 자산 상세의 "분실 신고" 가 여기로 온다.
 * 신고할 수 없는 자산(남의 자산·판정 중·폐기)이면 404 — 있다는 것도 드러내지 않는다.
 */
export default async function ReportPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ asset?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const assetId = uuidOr404((await props.searchParams).asset ?? '')
  const a = await orNotFound(getReportTarget(ctx, assetId))

  return (
    <section className="incidents incidents--report">
      <PageHead title={ko.reportTitle} desc={ko.reportHelp} />
      <div className="card">
        <dl>
          <dt>{ko.lossColAsset}</dt><dd><Link className="mono" href={assetHref(locale, a.assetId)}>{a.assetNo}</Link> {a.name}</dd>
          <dt>{ko.colHolder}</dt>
          <dd>{a.holderId && a.holderName ? <Link href={personHref(locale, a.holderId)}>{a.holderName}</Link> : (a.holderName ?? '—')}</dd>
        </dl>
      </div>
      <ReportForm assetId={a.assetId} back={assetHref(locale, a.assetId)} />
    </section>
  )
}
