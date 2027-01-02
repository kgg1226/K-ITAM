// 관리자 설정 › 알림 · 메신저(screens.md, 03-flows 17, 단계 U-6). `notify` 조회로 연다 — 받는 계정 정하기 · 메신저 발송 켜기는 `notify` 수정.
// 메신저 선택 · 웹훅 주소 · 테스트 발송은 2026-12-29 외부 연동 탭으로 옮겼다(13-383 ① · 리뷰 R-315). 받는 계정 정하기는 2026-11-23 에 알림함에서 여기로 옮겼다(E-6 대체).
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignNotification, canReadNotifySettings } from '@/core/domain/auth/policy'
import { listReceiverRows } from '@/core/app/notify/inbox'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { ReceiverTable } from '@/core/ui/receiver-table'
import { settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

export default async function NotifySettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canReadNotifySettings(ctx)) notFound()
  const { locale } = await props.params
  const [head, rows] = await Promise.all([adminSettingsHead(ctx), listReceiverRows(ctx)])
  const editable = canAssignNotification(ctx)

  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/notify" locale={locale} />
      <div className="settings__card">
        {/* 표 · 저장 막대. 저장 막대는 받는 계정 · 메신저 발송을 한 번에 저장한다(S-13). 메신저 연결은 외부 연동 탭으로 옮겼다(13-383 ① · 리뷰 R-315) */}
        <ReceiverTable rows={rows} editable={editable} />
      </div>
    </section>
  )
}
