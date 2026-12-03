import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignManager, canRegisterAsset } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { PageHead } from '@/core/ui/page-head'
import { listLeafClasses } from '@/modules/classification/reads'
import { ko } from '../locales/ko'
import { listAssetManagerCandidates } from '../service'
import { AssetForm } from './asset-form'

export default async function AssetNewPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  // 등록 권한이 없으면 없는 화면과 같다 — 404(07-permissions). 도메인 오류를 던지면 서버 컴포넌트에서 500 이 된다(리뷰 R-65 가)
  if (!canRegisterAsset(ctx)) notFound()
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
