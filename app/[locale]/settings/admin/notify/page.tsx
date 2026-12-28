// 관리자 설정 › 알림 · 메신저(screens.md, 03-flows 17, 단계 U-6). `notify` 조회로 연다 — 받는 계정 정하기 · 메신저 선택 · 메신저 발송 켜기 ·
// 테스트 발송은 `notify` 수정. 받는 계정 정하기는 2026-11-23 에 알림함에서 여기로 옮겼다(E-6 대체).
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignNotification, canReadNotifySettings } from '@/core/domain/auth/policy'
import { listReceiverRows } from '@/core/app/notify/inbox'
import { getMessengerStatus } from '@/core/app/notify/settings'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { ReceiverTable } from '@/core/ui/receiver-table'
import { MessengerBox } from '@/core/ui/messenger-box'

export default async function NotifySettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canReadNotifySettings(ctx)) notFound()
  const { locale } = await props.params
  const [head, rows, messenger] = await Promise.all([adminSettingsHead(ctx), listReceiverRows(ctx), getMessengerStatus(ctx)])
  const editable = canAssignNotification(ctx)

  return (
    <section className="settings">
      <AdminSettingsHead head={head} current="/settings/admin/notify" locale={locale} />
      <div className="settings__card">
        {/* 정본 Ex15 — 표 · 메신저 연결 · 저장 막대 순서. 저장 막대는 받는 계정 · 메신저 발송을 한 번에 저장한다(S-13) */}
        <ReceiverTable rows={rows} editable={editable} messengerBox={<MessengerBox status={messenger} editable={editable} />} />
      </div>
    </section>
  )
}
