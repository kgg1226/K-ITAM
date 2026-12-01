import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignManager, canRegisterAsset } from '@/core/domain/auth/policy'
import { Forbidden } from '@/core/domain/errors'
import { PageHead } from '@/core/ui/page-head'
import { listLeafClasses } from '@/modules/classification/reads'
import { ko } from '../locales/ko'
import { listAssetManagerCandidates } from '../service'
import { AssetForm } from './asset-form'

export default async function AssetNewPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canRegisterAsset(ctx)) throw new Forbidden()
  const { locale } = await props.params
  // 관리 책임자 고르기는 최고 관리자에게만(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 리뷰 R-53)
  const [classes, managerCandidates] = await Promise.all([
    listLeafClasses(ctx),
    canAssignManager(ctx) ? listAssetManagerCandidates(ctx) : Promise.resolve(null),
  ])

  return (
    <section className="asset-page">
      <PageHead title={ko.assetNewTitle} desc={ko.formHelp} />
      <AssetForm
        locale={locale}
        classes={classes.map((c) => ({ id: c.id, name: c.name, code: c.code }))}
        defs={[]}
        managerCandidates={managerCandidates}
      />
    </section>
  )
}
