// 관리자 설정 › 기능(screens.md "관리자 설정", 03-decisions 13-341 · 리뷰 R-287). 최고 관리자만 — 다른 사람에게는 탭이 없고 주소는 404.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { listFeatures } from '@/core/app/settings/features'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { FeatureForm } from '@/core/ui/feature-form'

export default async function FeatureSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!isSuperadmin(ctx)) notFound()
  const { locale } = await props.params
  const [head, features] = await Promise.all([adminSettingsHead(ctx), listFeatures(ctx)])
  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/features" locale={locale} />
      <FeatureForm dto={features} />
    </section>
  )
}
