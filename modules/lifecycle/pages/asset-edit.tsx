import { requireCtx } from '@/core/auth/require-ctx'
import { uuidOr404 } from '@/core/http/page-guard'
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
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)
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
