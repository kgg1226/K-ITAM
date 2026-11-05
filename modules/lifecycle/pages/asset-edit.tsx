import { requireCtx } from '@/core/auth/require-ctx'
import { canWriteAsset } from '@/core/domain/auth/policy'
import { Forbidden } from '@/core/domain/errors'
import { listLeafClasses } from '@/modules/classification/reads'
import { getAsset } from '../service'
import { ko } from '../locales/ko'
import { AssetForm } from './asset-form'

export default async function AssetEditPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  if (!canWriteAsset(ctx)) throw new Forbidden()
  const { locale, id } = await props.params
  const [asset, classes] = await Promise.all([getAsset(ctx, id), listLeafClasses(ctx)])

  return (
    <section className="asset-page">
      <header className="asset-page__head">
        <h1>{ko.editTitle}</h1>
        <p>{asset.assetNo}</p>
      </header>
      <AssetForm
        locale={locale}
        classes={classes.map((c) => ({ id: c.id, name: c.name, code: c.code }))}
        asset={asset}
        defs={asset.attrDefs}
      />
    </section>
  )
}
