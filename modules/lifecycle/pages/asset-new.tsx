import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignManager, canRegisterAsset } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { PageHead } from '@/core/ui/page-head'
import { listClassLives, listLeafClasses } from '@/modules/classification/reads'
import { Panels } from '@/core/ui/panels'
import { ko } from '../locales/ko'
import { listAssetManagerCandidates, listInstallLocationChoices } from '../service'
import { AssetForm } from './asset-form'
import { endpointHiddenAttrKeys } from '@/core/app/endpoint/read'

export default async function AssetNewPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  // 등록 권한이 없으면 없는 화면과 같다 — 404(07-permissions). 도메인 오류를 던지면 서버 컴포넌트에서 500 이 된다(리뷰 R-65 가)
  if (!canRegisterAsset(ctx)) notFound()
  const { locale } = await props.params
  // 관리 책임자 고르기는 최고 관리자에게만(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 리뷰 R-53)
  // 분류 내용연수(상위에서 물려받은 값) — 취득일과 함께 내용연수 만료를 미리 채운다(13-198). 취득일 칸이 없는 사람은 채움이 없다
  const [classes, lives, managerCandidates, locations] = await Promise.all([
    listLeafClasses(ctx),
    listClassLives(ctx),
    canAssignManager(ctx) ? listAssetManagerCandidates(ctx) : Promise.resolve(null),
    listInstallLocationChoices(ctx),
  ])
  const years = new Map(lives.map((l) => [l.id, l.years]))

  return (
    <section className="asset-page">
      <PageHead title={ko.assetNewTitle} desc={ko.formHelp} />
      <AssetForm
        locale={locale}
        classes={classes.map((c) => ({ id: c.id, name: c.name, code: c.code, lifeYears: years.get(c.id) ?? null }))}
        defs={[]}
        managerCandidates={managerCandidates}
        hiddenAttrKeys={endpointHiddenAttrKeys()}
        locations={locations.map((l) => l.name)}
      >
        {/* 등록 칸 안의 조각 — cost 의 "취득일"(구매 정보와 같은 판정일 때만, 03-decisions 13-198 · 리뷰 R-112) */}
        <Panels ctx={ctx} place="asset.new" locale={locale} />
      </AssetForm>
    </section>
  )
}
