// 일반 설정(screens.md "설정", 시안 Settings, 단계 U-6) — 본인에게만 적용되는 설정. 로그인한 누구나 연다.
// 화면 테마(쿠키) · 받을 알림(notification_mute) · 화면 안내(user_pref). 머리 오른쪽에 설정 검색.
// 최고 관리자에게만 보이던 "외부 연동" 카드는 2026-12-29 관리자 설정 › 외부 연동 탭으로 옮겼다(13-383 · 리뷰 R-315).
import { cookies } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { readTheme } from '@/core/domain/theme'
import { managedByOf, settingsOf } from '@/core/slots'
import { IP_GUIDE, boxGuides, dismissedGuidesOf, listMyNotifications } from '@/core/app/settings/prefs'
import { canManageIpGuard, isSuperadmin } from '@/core/domain/auth/policy'
import { settingsText as t } from '@/core/locales/ko'
import { ThemeToggle } from '@/core/ui/theme-toggle'
import { SettingsSearch } from '@/core/ui/settings-search'
import { PageHead } from '@/core/ui/page-head'
import { GuideReset, GuideSwitch, MuteList } from '@/core/ui/general-settings'
import { listDevicesOf, multiDeviceOn } from '@/core/app/access/multi-device'
import { DeviceTable } from '@/core/ui/device-list'
import { deviceListText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.generalTitle }

export default async function SettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  // 고른 적이 없으면 라이트(기본)로 보인다. layout 이 같은 쿠키로 <html> 을 그린다.
  const theme = readTheme((await cookies()).get('theme')?.value) ?? 'light'
  // 관리 책임자로 맡은 소프트웨어 — 받을 알림의 "관리 책임자 · Slack 외 1건" 꼬리표. 소프트웨어는 모듈의 표라 core 창구로 받는다.
  const managed = ctx.personId ? ((await managedByOf(ctx, [ctx.personId])).get(ctx.personId) ?? []) : []
  const software = managed.filter((m) => m.kind === 'software').map((m) => m.label)
  // 등록 기기(13-348 ⑤) — 멀티 디바이스가 켜져 있을 때만 카드를 그린다
  const devices = (await multiDeviceOn()) ? await listDevicesOf(ctx, ctx.userId) : null
  const [rows, guides] = await Promise.all([listMyNotifications(ctx, software), dismissedGuidesOf(ctx)])

  return (
    <section className="settings">
      {/* 머리 오른쪽의 설정 검색이 주 버튼 자리다(S-2) — 이 화면에는 그 밖의 일이 없다 */}
      <PageHead
        title={t.generalTitle}
        primary={<SettingsSearch items={settingsOf(ctx)} locale={locale} />}
      />
      <div className="settings__card">
        <h2 className="settings__sub">
          {t.mine} <span className="settings__scope">{t.mineScope}</span>
        </h2>
        <div className="settings__row" id="theme">
          <span className="settings__label">{t.theme}</span>
          <ThemeToggle current={theme} />
        </div>
        <div className="settings__row settings__row--top" id="notify">
          {/* 정의는 제목 title 로만(13-247, R-213). 메신저 발송은 관리자 설정 › 알림 · 메신저 한 곳에서 변경한다 — 최고 관리자에게만 그 링크(13-391 · 리뷰 R-333) */}
          <span className="settings__label" title={t.notifyHelp}>{t.notify}</span>
          <div className="settings__body">
            <MuteList rows={rows} messengerHref={isSuperadmin(ctx) ? `/${locale}/settings/admin/notify` : null} />
          </div>
        </div>
        <div className="settings__row settings__row--top" id="guides">
          <span className="settings__label">{t.guides}</span>
          <div className="settings__body">
            {/* IP 제한 안내 띠는 그 띠를 보는 사람(IP 제한을 맡는 사람)에게만 — 03-flows 2 "설정 권유" */}
            {canManageIpGuard(ctx) && <GuideSwitch guideKey={IP_GUIDE} shown={!guides.includes(IP_GUIDE)} />}
            <GuideReset count={boxGuides(guides).length} />
          </div>
        </div>
      </div>
      {devices && (
        <div className="settings__card" id="devices">
          <h2 className="settings__sub">{deviceListText.title}</h2>
          <DeviceTable rows={devices} mine />
        </div>
      )}
    </section>
  )
}
