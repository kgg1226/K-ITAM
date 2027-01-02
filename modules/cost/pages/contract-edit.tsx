import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageCost } from '@/core/domain/auth/policy'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { PageHead } from '@/core/ui/page-head'
import { listSoftware } from '@/modules/account/reads'
import { getContract, listCloudAccountOptions, listPreviousChoices } from '../service'
import { ko } from '../locales/ko'
import { ContractForm } from './contract-form'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.contractDetailTitle }

export default async function ContractEditPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  if (!canManageCost(ctx)) notFound()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)

  const contract = await orNotFound(getContract(ctx, id))
  // "이전 계약" 고르기 칸의 선택지 — 같은 대상의 계약(03-decisions 13-166 ②, 리뷰 R-72)
  const [software, previousChoices, cloud] = await orNotFound(Promise.all([listSoftware(ctx), listPreviousChoices(ctx, id), listCloudAccountOptions(ctx)]))

  return (
    <section className="contract">
      <PageHead title={contract.name} desc={ko.editHelp} />
      <ContractForm
        locale={locale}
        software={software.map((s) => ({ id: s.id, name: s.name, plans: s.plans.length === 1 && s.plans[0]!.isDefault ? [] : s.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })) }))}
        contract={contract}
        previousChoices={previousChoices}
        cloud={cloud}
      />
    </section>
  )
}
