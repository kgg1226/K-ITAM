import { requireCtx } from '@/core/auth/require-ctx'
import { canManageCost } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { orNotFound } from '@/core/http/page-guard'
import { listSoftware } from '@/modules/account/reads'
import { ko } from '../locales/ko'
import { ContractForm } from './contract-form'

export default async function ContractNewPage(props: {
  params: Promise<{ locale: string }>
}) {
  const ctx = await requireCtx()
  // 비용 권한이 없으면 이 화면이 있다는 것도 알리지 않는다 — 07-permissions.
  // 권한이 없으면 이 화면이 있다는 것도 알리지 않는다 — 07-permissions.
  if (!canManageCost(ctx)) notFound()
  const { locale } = await props.params
  const software = await orNotFound(listSoftware(ctx))

  return (
    <section className="contract">
      <header className="contract__head">
        <div>
          <h1>{ko.contractNewTitle}</h1>
          <p className="contract__vendor">{ko.newHelp}</p>
        </div>
      </header>
      <ContractForm locale={locale} software={software.map((s) => ({ id: s.id, name: s.name }))} />
    </section>
  )
}
