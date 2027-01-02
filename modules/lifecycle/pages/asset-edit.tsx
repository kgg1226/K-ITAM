import { requireCtx } from '@/core/auth/require-ctx'
import { notFound } from 'next/navigation'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { PageHead } from '@/core/ui/page-head'
import { listLeafClasses } from '@/modules/classification/reads'
import { PICK_MANAGER } from '@/modules/directory/reads'
import { getAsset, listInstallLocationChoices } from '../service'
import { ko } from '../locales/ko'
import { AssetForm } from './asset-form'
import { endpointHiddenAttrKeys } from '@/core/app/endpoint/read'
import { listOsChoices } from '@/core/app/eol'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.editTitle }

export default async function AssetEditPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)
  // 없는 id 는 404 — 도메인 `NotFound` 를 그대로 두면 서버 컴포넌트에서 500 이 된다(리뷰 R-65 가, `core/http/page-guard.ts`)
  const [asset, classes] = await orNotFound(Promise.all([getAsset(ctx, id), listLeafClasses(ctx)]))
  // `asset` 수정 또는 그 자산의 관리 책임자 — 서버가 그 자산으로 판정했다(07-permissions, 단계 U-5b). 못 고치면 없는 것과 같다
  if (!asset.can.write) notFound()
  // OS 선택지(13-450 · 리뷰 R-420) — 저장된 값은 그 선택지로 열고, 없으면 직접 입력 상태로 연다
  const [locations, osChoices] = await Promise.all([listInstallLocationChoices(ctx), listOsChoices()])

  return (
    <section className="asset-page">
      <PageHead title={ko.editTitle} desc={asset.assetNo} />
      <AssetForm
        locale={locale}
        classes={classes.map((c) => ({ id: c.id, name: c.name, code: c.code }))}
        asset={asset}
        defs={asset.attrDefs}
        // 관리 책임자 고르기는 최고 관리자에게만 — 서버가 그 사람으로 판정했다(리뷰 R-53). 후보는 찾을 때 불러온다(13-362)
        managerSource={asset.can.assignManager ? PICK_MANAGER : null}
        hiddenAttrKeys={endpointHiddenAttrKeys()}
        locations={locations.map((l) => l.name)}
        osChoices={osChoices}
      />
    </section>
  )
}
