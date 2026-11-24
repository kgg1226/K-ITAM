import { requireCtx } from '@/core/auth/require-ctx'
import { uuidOr404 } from '@/core/http/page-guard'
import { NotFound } from '@/core/domain/errors'
import { listLeafClasses } from '@/modules/classification/reads'
import { getAsset } from '../service'
import { ko } from '../locales/ko'
import { AssetForm } from './asset-form'

export default async function AssetEditPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)
  const [asset, classes] = await Promise.all([getAsset(ctx, id), listLeafClasses(ctx)])
  // `asset` 수정 또는 그 자산의 관리 책임자 — 서버가 그 자산으로 판정했다(07-permissions, 단계 U-5b). 못 고치면 없는 것과 같다
  if (!asset.can.write) throw new NotFound(id)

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
