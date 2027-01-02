// 관리자 설정 › 회사 정보(screens.md, 05-questions U6-3 (가), 단계 U-6). `company` 조회로 연다 — 수정 권한이 없으면 "조회" 로 보인다.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { getCompany } from '@/core/app/settings/company'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { CompanyForm } from '@/core/ui/company-form'
import { MediaCycleForm } from '@/core/ui/media-cycle-form'
import { canCheckTask, canEditCompany, canReadCompany } from '@/core/domain/auth/policy'
import { getMediaReviewCycle } from '@/core/app/settings/media-cycle'
import { settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

export default async function CompanySettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canReadCompany(ctx)) notFound()
  const { locale } = await props.params
  const media = canCheckTask(ctx, 'REMOVABLE_MEDIA_REVIEW')
  const [head, company, cycle] = await Promise.all([adminSettingsHead(ctx), getCompany(ctx), media ? getMediaReviewCycle(ctx) : null])

  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/company" locale={locale} />
      <CompanyForm dto={company} editable={canEditCompany(ctx)} />
      {/* 보조저장매체 실태 점검 주기(13-255) — 최고 관리자만 */}
      {cycle && <MediaCycleForm cycle={cycle} />}
    </section>
  )
}
