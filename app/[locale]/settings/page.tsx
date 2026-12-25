// 일반 설정(screens.md "설정", 시안 Settings, 단계 U-6) — 본인에게만 적용되는 설정. 로그인한 누구나 연다.
// 화면 테마(쿠키) · 받을 알림(notification_mute) · 화면 안내(user_pref). 머리 오른쪽에 설정 검색.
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
import { Integrations } from '@/core/ui/integrations'
import { canSeeEndpointIntegration, endpointIntegration } from '@/core/app/endpoint/read'
import { canSeeCloudIntegration, cloudIntegration } from '@/core/app/cloud/read'
import { cloudCredentialView } from '@/core/app/cloud/credential'
import { cloudBillLine } from '@/core/app/cloud/bill'
import { cloudBackupDenied } from '@/core/app/cloud/backup'
import { cloudExposureDenied } from '@/core/app/cloud/exposure'
import { isFeatureOn } from '@/core/domain/features'
import { countUnlinkedCloudAccounts } from '@/modules/cost/reads'
import { findRemoteAccessIntegration } from '@/modules/ip-guard/reads'
import { getPeopleSyncLine, getTrainingSyncLines } from '@/modules/directory/reads'
import { PeopleSyncLine, TrainingSyncLines } from '@/modules/directory/ui'
import { listSeatConnections } from '@/modules/account/reads'
import { SeatSyncLines } from '@/modules/account/ui'
import { listDevicesOf, multiDeviceOn } from '@/core/app/access/multi-device'
import { DeviceTable } from '@/core/ui/device-list'
import { deviceListText } from '@/core/locales/ko'

export default async function SettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  // 고른 적이 없으면 라이트(기본)로 보인다. layout 이 같은 쿠키로 <html> 을 그린다.
  const theme = readTheme((await cookies()).get('theme')?.value) ?? 'light'
  // 관리 책임자로 맡은 소프트웨어 — 받을 알림의 "관리 책임자 · Slack 외 1건" 꼬리표. 소프트웨어는 모듈의 표라 core 창구로 받는다.
  const managed = ctx.personId ? ((await managedByOf(ctx, [ctx.personId])).get(ctx.personId) ?? []) : []
  const software = managed.filter((m) => m.kind === 'software').map((m) => m.label)
  const seeCloud = canSeeCloudIntegration(ctx)
  // 등록 기기(13-348 ⑤) — 멀티 디바이스가 켜져 있을 때만 카드를 그린다
  const devices = (await multiDeviceOn()) ? await listDevicesOf(ctx, ctx.userId) : null
  const [rows, guides, endpoint, cloud, remote, credential, bill, unlinked, sync, seatLines, backupDenied, exposureDenied, peopleLine] = await Promise.all([
    listMyNotifications(ctx, software), dismissedGuidesOf(ctx),
    // 외부 연동(13-278 ④) — 연동 설정 권한자(최고 관리자)만
    canSeeEndpointIntegration(ctx) ? endpointIntegration() : Promise.resolve(null),
    // 클라우드 목록 대조(13-280 ④) — 같은 카드의 둘째 줄
    seeCloud ? cloudIntegration() : Promise.resolve(null),
    // 원격 접속 기록(13-281 · 리뷰 R-235) — 같은 카드의 셋째 줄, 접속 위치를 켰을 때만
    canSeeEndpointIntegration(ctx) ? findRemoteAccessIntegration() : Promise.resolve(null),
    // AWS 읽기 연결(13-342 · 리뷰 R-288) — 자격 표시 · 청구액 수집 갈래 · 연결할 계약 없는 계정 수
    seeCloud ? cloudCredentialView(ctx) : Promise.resolve(null),
    seeCloud ? cloudBillLine() : Promise.resolve(null),
    seeCloud ? countUnlinkedCloudAccounts() : Promise.resolve(0),
    // 보안 교육 이수 · 서약 자동 수집(13-290 · 리뷰 R-244) — 같은 카드의 넷째 · 다섯째 줄, 기능이 켜졌을 때만(서버가 판단)
    getTrainingSyncLines(ctx),
    // 업무 도구 시트 자동 반영(13-349 · 리뷰 R-293) — 같은 카드의 업무 도구 줄, 최고 관리자 · 기능이 켜졌을 때만(서버가 판단)
    listSeatConnections(ctx),
    // 백업 시각 수집(리뷰 R-291) — 권한이 없을 때만 "백업 조회 · 권한 없음" 갈래
    seeCloud ? cloudBackupDenied() : Promise.resolve(false),
    // 외부 공개 판정(리뷰 R-271) — 기능이 켜졌고 권한이 없을 때만 "공개 판정 · 권한 없음" 갈래
    seeCloud && isFeatureOn(ctx.features, 'public-servers') ? cloudExposureDenied() : Promise.resolve(false),
    // 임직원 자동 반영(13-357 · 리뷰 R-300) — 업무 도구 줄 아래 한 줄, 최고 관리자 · 기능이 켜졌을 때만(서버가 판단)
    getPeopleSyncLine(ctx),
  ])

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
          {/* 정의는 제목 title 로만(13-247, R-213) — 최고 관리자에게는 메신저 발송 스위치 설명을 덧붙인다(S-12) */}
          <span className="settings__label" title={isSuperadmin(ctx) ? `${t.notifyHelp} ${t.notifySlackHelp}` : t.notifyHelp}>{t.notify}</span>
          <div className="settings__body">
            <MuteList rows={rows} slackSwitch={isSuperadmin(ctx)} />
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
      {endpoint && cloud && <Integrations endpoint={endpoint} cloud={cloud} credential={credential} bill={bill} backupDenied={backupDenied} exposureDenied={exposureDenied} unlinked={unlinked} remote={remote} extra={<><TrainingSyncLines lines={sync} /><SeatSyncLines lines={seatLines} /><PeopleSyncLine line={peopleLine} /></>} />}
    </section>
  )
}
