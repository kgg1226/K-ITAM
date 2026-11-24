import { requireCtx } from '@/core/auth/require-ctx'
import { canRegisterAsset } from '@/core/domain/auth/policy'
import { Forbidden } from '@/core/domain/errors'
import { listLeafClasses } from '@/modules/classification/reads'
import { ko } from '../locales/ko'
import { AssetForm } from './asset-form'

export default async function AssetNewPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canRegisterAsset(ctx)) throw new Forbidden()
  const { locale } = await props.params
  const classes = await listLeafClasses(ctx)

  return (
    <section className="asset-page">
      <header className="asset-page__head">
        <h1>{ko.assetNewTitle}</h1>
        <p>{ko.formHelp}</p>
      </header>
      <AssetForm
        locale={locale}
        classes={classes.map((c) => ({ id: c.id, name: c.name, code: c.code }))}
        defs={[]}
      />
    </section>
  )
}
