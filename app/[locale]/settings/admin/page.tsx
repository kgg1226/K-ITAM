// 관리자 설정(screens.md, 단계 U-6) — 볼 수 있는 첫 탭으로 보낸다. 볼 수 있는 탭이 없으면 404(05-questions U6-3).
import { notFound, redirect } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { adminSettingsTabs } from '@/core/slots'

export default async function AdminSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const first = adminSettingsTabs(ctx)[0]
  if (!first) notFound()
  redirect(`/${locale}${first.href}`)
}
