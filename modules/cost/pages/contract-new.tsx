import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageCost } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { contractHref } from '@/core/ui/links'
import { listSoftware } from '@/modules/account/reads'
import { ko } from '../locales/ko'
import { getRenewDraft, listCloudAccountOptions, listLastContractTerms } from '../service'
import { ContractForm } from './contract-form'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.contractNewTitle }

export default async function ContractNewPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ software?: string | string[]; plan?: string | string[]; renewFrom?: string | string[] }>
}) {
  const ctx = await requireCtx()
  // 비용 권한이 없으면 이 화면이 있다는 것도 알리지 않는다 — 07-permissions.
  if (!canManageCost(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams

  /**
   * 갱신(03-decisions 13-166, 리뷰 R-72) — `?renewFrom=<앞 계약 id>`. service 가 비용 수정 권한과 함께 앞 계약을 읽어 채울 값만 준다.
   * 없음 · 갱신이 없는 계약(일회성 · 해지) · 권한 없음 · uuid 가 아닌 값은 **빈 등록 화면이 아니라 404** 다 — 주소의 값을 그대로 믿지 않는다.
   */
  const renewFrom = q.renewFrom === undefined ? null : typeof q.renewFrom === 'string' ? uuidOr404(q.renewFrom) : notFound()
  const [software, lastTerms, renew, cloud] = await Promise.all([
    orNotFound(listSoftware(ctx)),
    listLastContractTerms(ctx),
    renewFrom ? orNotFound(getRenewDraft(ctx, renewFrom)) : Promise.resolve(undefined),
    listCloudAccountOptions(ctx),
  ])
  // 소프트웨어 상세의 "계약 등록" 가 대상을 채운 채 연다(screens.md). 목록에 없는 id 는 버린다 —
  // 주소의 값을 그대로 믿지 않는다. 플랜은 그 소프트웨어의 것일 때만 받는다.
  const sw = renew ? undefined : software.find((s) => s.id === q.software)
  const initial = sw
    ? { softwareId: sw.id, planId: sw.plans.some((p) => p.id === q.plan) ? (q.plan as string) : null }
    : undefined

  return (
    <section className="contract">
      <PageHead title={ko.contractNewTitle} desc={renew ? undefined : ko.newHelp} />
      {/* 머리 아래 "앞 계약: <이름 · 기간>" 한 줄(screens 계약 "갱신 · 연도별 비용") */}
      {renew && (
        <p className="contract__prev">
          {ko.renewPrevLabel}{' '}
          <Link href={contractHref(locale, renew.previous.id)}>{renew.previous.name}</Link>
          {' · '}
          <span className="nowrap">{showDate(renew.previous.startDate)} ~ {showDate(renew.previous.endDate)}</span>
        </p>
      )}
      <ContractForm
        locale={locale}
        software={software.map((s) => ({ id: s.id, name: s.name, plans: s.plans.length === 1 && s.plans[0]!.isDefault ? [] : s.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })) }))}
        initial={initial}
        renew={renew}
        cloud={cloud}
        // 갱신은 새 계약 추가다 — 같은 대상의 지난 계약의 기간을 기본으로(03-flows 12 "계약 기간과 종료일", 리뷰 R-39)
        lastTerms={Object.fromEntries(lastTerms.map((t) => [t.key, t.term]))}
      />
    </section>
  )
}
