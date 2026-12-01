import { requireCtx } from '@/core/auth/require-ctx'
import { canManageCost } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { orNotFound } from '@/core/http/page-guard'
import { PageHead } from '@/core/ui/page-head'
import { listSoftware } from '@/modules/account/reads'
import { ko } from '../locales/ko'
import { listLastContractTerms } from '../service'
import { ContractForm } from './contract-form'

export default async function ContractNewPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ software?: string; plan?: string }>
}) {
  const ctx = await requireCtx()
  // 비용 권한이 없으면 이 화면이 있다는 것도 알리지 않는다 — 07-permissions.
  // 권한이 없으면 이 화면이 있다는 것도 알리지 않는다 — 07-permissions.
  if (!canManageCost(ctx)) notFound()
  const { locale } = await props.params
  const [software, lastTerms] = await Promise.all([orNotFound(listSoftware(ctx)), listLastContractTerms(ctx)])
  // 소프트웨어 상세의 "계약 추가" 가 대상을 채운 채 연다(screens.md). 목록에 없는 id 는 버린다 —
  // 주소의 값을 그대로 믿지 않는다. 플랜은 그 소프트웨어의 것일 때만 받는다.
  const q = await props.searchParams
  const sw = software.find((s) => s.id === q.software)
  const initial = sw
    ? { softwareId: sw.id, planId: sw.plans.some((p) => p.id === q.plan) ? q.plan! : null }
    : undefined

  return (
    <section className="contract">
      <PageHead title={ko.contractNewTitle} desc={ko.newHelp} />
      <ContractForm
        locale={locale}
        software={software.map((s) => ({ id: s.id, name: s.name, plans: s.plans.length === 1 && s.plans[0]!.isDefault ? [] : s.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })) }))}
        initial={initial}
        // 갱신은 새 계약 추가다 — 같은 대상의 지난 계약의 기간을 기본으로(03-flows 12 "계약 기간과 종료일", 리뷰 R-39)
        lastTerms={Object.fromEntries(lastTerms.map((t) => [t.key, t.term]))}
      />
    </section>
  )
}
