// 관리자 설정 › 회사 정보(screens.md, 05-questions U6-3 (가), 단계 U-6). `company` 조회로 연다 — 수정 권한이 없으면 "조회" 로 보인다.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canEditCompany, canReadCompany } from '@/core/domain/auth/policy'
import { getCompany } from '@/core/app/settings/company'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { CompanyForm } from '@/core/ui/company-form'

export default async function CompanySettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canReadCompany(ctx)) notFound()
  const { locale } = await props.params
  const [head, company] = await Promise.all([adminSettingsHead(ctx), getCompany(ctx)])

  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/company" locale={locale} />
      <CompanyForm dto={company} editable={canEditCompany(ctx)} />
    </section>
  )
}
