// 관리자 설정 › 정보 공개 범위(screens.md "관리자 설정", 시안 SuperAdminVisibility, 07-permissions, 단계 U-4).
// 최고 관리자만.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { getVisibility } from '@/core/app/access/visibility'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { VisibilityEditor } from '@/core/ui/admin-visibility'
import { adminText as t, settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

export default async function AdminVisibilityPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const rows = await getVisibility(ctx)

  return (
    <section className="admin">
      <AdminSettingsHead head={await adminSettingsHead(ctx)} current="/admin/visibility" locale={locale} />
      <VisibilityEditor rows={rows} />
    </section>
  )
}
