import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageCost } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { listSoftware } from '@/modules/account/reads'
import { getContract } from '../service'
import { ko } from '../locales/ko'
import { ContractForm } from './contract-form'

export default async function ContractEditPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  if (!canManageCost(ctx)) throw new NotFound()
  const { locale, id } = await props.params

  let contract
  try {
    contract = await getContract(ctx, id)
  } catch (e) {
    if (e instanceof NotFound) notFound()
    throw e
  }
  const software = await listSoftware(ctx)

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
        software={software.map((s) => ({ id: s.id, name: s.name }))}
        contract={contract}
      />
    </section>
  )
}
