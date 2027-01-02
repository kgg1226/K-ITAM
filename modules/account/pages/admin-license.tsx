// 관리자 설정 › 라이선스(01-structure R-27 — 처음엔 "일반" 이었으나 개인 "일반 설정" 과 겹쳐 바꿨다, screens.md "관리자 설정", 05-questions U8-2 (나), 단계 U-8). 직무 기본 라이선스 자동 요청 켜기 · 끄기 —
// `software` 수정 권한으로 연다. 탭은 `slot.ts` 가 끼운다(group '/settings/admin').
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageAccount } from '@/core/domain/auth/policy'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { getJobDefaultRequests } from '../service'
import { ko } from '../locales/ko'
import { JobDefaultToggle } from './job-default-toggle'
import { settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

export default async function AdminLicensePage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManageAccount(ctx)) notFound()
  const { locale } = await props.params
  const [head, state] = await Promise.all([adminSettingsHead(ctx), getJobDefaultRequests(ctx)])
  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/license" locale={locale} />
      <section className="settings__card" aria-labelledby="job-default-requests">
        <h2 id="job-default-requests" className="settings__sub">{ko.adminLicenseTitle}</h2>
        <p className="form-help">{ko.adminLicenseHelp}</p>
        <JobDefaultToggle state={state} />
      </section>
    </section>
  )
}
