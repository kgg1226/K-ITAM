// 최고 관리자 설정 › 정보 공개 범위(screens.md "최고 관리자 설정", 시안 SuperAdminVisibility, 07-permissions, 단계 U-4).
// 최고 관리자만.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { getVisibility } from '@/core/app/access/visibility'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { VisibilityEditor } from '@/core/ui/admin-visibility'
import { adminText as t } from '@/core/locales/ko'

export default async function AdminVisibilityPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const rows = await getVisibility(ctx)

  return (
    <section className="admin">
      <header className="settings__head">
        <h1>{t.title}</h1>
        <p>{t.help}</p>
      </header>
      <Tabs items={tabsOf(ctx, '/admin/users')} current="/admin/visibility" locale={locale} />
      <VisibilityEditor rows={rows} />
    </section>
  )
}
