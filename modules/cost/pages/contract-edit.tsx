import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageCost } from '@/core/domain/auth/policy'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { listSoftware } from '@/modules/account/reads'
import { getContract } from '../service'
import { ko } from '../locales/ko'
import { ContractForm } from './contract-form'

export default async function ContractEditPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  if (!canManageCost(ctx)) notFound()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)

  const contract = await orNotFound(getContract(ctx, id))
  const software = await orNotFound(listSoftware(ctx))

  return (
    <section className="contract">
      <header className="contract__head">
        <div>
          <h1>{contract.name}</h1>
          <p className="contract__vendor">{ko.editHelp}</p>
        </div>
      </header>
      <ContractForm
        locale={locale}
        software={software.map((s) => ({ id: s.id, name: s.name, plans: s.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })) }))}
        contract={contract}
      />
    </section>
  )
}
