import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignManager, canManageClassification, canRegisterAsset } from '@/core/domain/auth/policy'
import { startsWithClass } from '@/core/domain/asset-no-format'
import { peekAssetNo } from '@/core/app/settings/company'
import { classAddHref } from '@/core/ui/links'
import { notFound } from 'next/navigation'
import { PageHead } from '@/core/ui/page-head'
import { listClassLives, listLeafClasses } from '@/modules/classification/reads'
import { Panels } from '@/core/ui/panels'
import { ko } from '../locales/ko'
import { PICK_MANAGER } from '@/modules/directory/reads'
import { listInstallLocationChoices } from '../service'
import { AssetForm } from './asset-form'
import { endpointHiddenAttrKeys } from '@/core/app/endpoint/read'
import { listOsChoices } from '@/core/app/eol'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.assetNewTitle }

export default async function AssetNewPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  // 등록 권한이 없으면 없는 화면과 같다 — 404(07-permissions). 도메인 오류를 던지면 서버 컴포넌트에서 500 이 된다(리뷰 R-65 가)
  if (!canRegisterAsset(ctx)) notFound()
  const { locale } = await props.params
  // 관리 책임자 고르기는 최고 관리자에게만(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 리뷰 R-53)
  // 분류 내용연수(상위에서 물려받은 값) — 취득일과 함께 내용연수 만료를 미리 채운다(13-198). 취득일 칸이 없는 사람은 채움이 없다
  // 후보는 찾을 때 불러온다(검색형 사람 선택, 13-362 · 리뷰 R-280)
  // 분류 없이 저장할 때의 확인 한 줄(13-396 ③ · 리뷰 R-344) — 양식이 {분류} 로 시작할 때만 GEN- 안내. 양식 값은 화면에 보내지 않는다
  // OS 선택지(13-450 · 리뷰 R-420) — 보안 지원 종료 화면과 같은 조회 함수. 비었으면 직접 입력한다
  const [classes, lives, locations, numbering, osChoices] = await Promise.all([
    listLeafClasses(ctx),
    listClassLives(ctx),
    listInstallLocationChoices(ctx),
    peekAssetNo(),
    listOsChoices(),
  ])
  const years = new Map(lives.map((l) => [l.id, l.years]))

  return (
    <section className="asset-page">
      <PageHead title={ko.assetNewTitle} />
      <AssetForm
        locale={locale}
        classes={classes.map((c) => ({ id: c.id, name: c.name, code: c.code, lifeYears: years.get(c.id) ?? null }))}
        defs={[]}
        managerSource={canAssignManager(ctx) ? PICK_MANAGER : null}
        hiddenAttrKeys={endpointHiddenAttrKeys()}
        locations={locations.map((l) => l.name)}
        osChoices={osChoices}
        noClass={{ gen: startsWithClass(numbering.format), addHref: canManageClassification(ctx) ? classAddHref(locale) : null }}
      >
        {/* 등록 칸 안의 조각 — cost 의 "취득일"(구매 정보와 같은 판정일 때만, 03-decisions 13-198 · 리뷰 R-112) */}
        <Panels ctx={ctx} place="asset.new" locale={locale} />
      </AssetForm>
    </section>
  )
}
