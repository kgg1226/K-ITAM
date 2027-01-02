import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { PageHead } from '@/core/ui/page-head'
import { canReadLoss } from '@/core/domain/auth/policy'
import { getReportTarget } from '../service'
import { canDrillOnAsset, canStartDrill } from '../rules'
import { ko } from '../locales/ko'
import { ReportForm } from './report-form'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { assetHref, personHref } from '@/core/ui/links'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.reportTitle }

/**
 * 분실 신고 — 확인 1: 사용자 재확인(03-flows 8). 자산 상세의 "분실 신고" 가 여기로 온다.
 * 신고할 수 없는 자산(남의 자산·판정 중·폐기)이면 404 — 있다는 것도 드러내지 않는다.
 * `?drill=1` 은 보안 사고 머리 "훈련 신고"(03-flows 8 "훈련 신고의 자리와 규칙" ② · 리뷰 R-289) — 자산 없이 시작해 "훈련" 이 켜진 채 고정이다.
 * 기능 `incident-drill` 이 꺼졌거나 신고 목록을 못 보면 404
 */
export default async function ReportPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ asset?: string; drill?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const sp = await props.searchParams
  const incidents = `/${locale}/incidents`
  if (sp.drill === '1' && !sp.asset) {
    if (!canStartDrill(ctx)) notFound()
    return (
      <section className="incidents incidents--report">
        <PageHead title={ko.reportTitle} />
        <ReportForm drill="fixed" back={incidents} done={incidents} />
      </section>
    )
  }
  const assetId = uuidOr404(sp.asset ?? '')
  const a = await orNotFound(getReportTarget(ctx, assetId))
  const back = assetHref(locale, a.assetId)

  return (
    <section className="incidents incidents--report">
      <PageHead title={ko.reportTitle} />
      <div className="card">
        <dl>
          <dt>{ko.lossColAsset}</dt><dd><Link className="mono" href={assetHref(locale, a.assetId)}>{a.assetNo}</Link> {a.name}</dd>
          <dt>{ko.colHolder}</dt>
          <dd>{a.holderId && a.holderName ? <Link href={personHref(locale, a.holderId)}>{a.holderName}</Link> : (a.holderName ?? '—')}</dd>
        </dl>
      </div>
      {/* 훈련으로 신고하면 보안 사고 탭으로 — 목록을 못 보는 사람(자기 자산 신고)은 자산 화면으로 */}
      <ReportForm
        assetId={a.assetId} back={back}
        drill={canDrillOnAsset(ctx) ? 'optional' : 'none'} done={canReadLoss(ctx) ? incidents : back}
      />
    </section>
  )
}

