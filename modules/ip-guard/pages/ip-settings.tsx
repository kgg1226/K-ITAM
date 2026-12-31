import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { clientIp } from '@/core/http/client-ip'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { canAddIpAllow, canManageIpGuard, canReleaseBlock, canSeeLoginLog, canSetPasswordLength } from '@/core/domain/auth/policy'
import { PASSWORD_MIN_CEIL, PASSWORD_MIN_DEFAULT, PASSWORD_MIN_FLOOR } from '@/core/domain/access/password'
import { passwordMinLength } from '@/core/app/settings/password-length'
import { sessionPolicyText } from '@/core/domain/auth/session'
import { findCompanyLoginState } from '@/core/app/access/company'
import { kstDayOf } from '@/core/domain/day'
import { getIpGuard, listBlocks } from '../service'
import { ko } from '../locales/ko'
import { IpGuardEditor } from './ip-settings-form'
import { BlockList } from './block-list'
import { PasswordLengthForm } from './password-length-form'
import { MultiDeviceForm } from './multi-device-form'
import { multiDeviceSummary } from '@/core/app/access/multi-device'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { common } from '@/core/locales/ko'
import { assetListHref } from '@/core/ui/links'
import { getInternetControlSummary } from '@/modules/lifecycle/reads'
import { InternetControlForm } from './internet-control-form'
import { settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

/**
 * 관리자 설정 › 접속 보안 탭(03-flows 2 · 3 · 07-permissions, screens.md "IP 제한 설정"). 접속 보안 조회 권한이 있으면 연다.
 * 허용 IP 추가 · 차단 해제는 접속 보안 수정, 켜기 · 끄기 · 확인 · 지우기는 최고 관리자 전용이다(03-decisions 8-1) — 권한 없는
 * 단추는 그리지 않는다. 현재 IP 는 서버가 헤더에서 읽어 미리 채운다 — "현재 IP 자동 입력". 자동 차단 목록은 아래에 둔다
 * (05-questions X-8 (ㄱ), 단계 U-6 — 로그인 이력에서 옮겼다). 비밀번호 최소 길이 칸은 접속 보안 수정 권한만 저장한다(13-338).
 */
export default async function IpSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const [dto, blocks] = await orNotFound(Promise.all([getIpGuard(ctx, clientIp(await headers())), listBlocks(ctx)]))
  const pwMin = await passwordMinLength()
  const md = await multiDeviceSummary(ctx)
  // 인터넷 접속 통제(13-322 · R-274) — 기능이 꺼졌으면 null(구획 없음)
  const ic = await getInternetControlSummary(ctx)
  const head = await adminSettingsHead(ctx)
  const manage = canManageIpGuard(ctx)
  const company = await findCompanyLoginState()
  const companyDay = company?.lastLoginAt ? kstDayOf(new Date(company.lastLoginAt))!.replaceAll('-', '/') : null

  return (
    <section className="ip-guard settings">
      <AdminSettingsHead head={head} current="/settings/ip" locale={locale} />
      {/* 회사 계정 로그인 상태 한 줄(13-282 ④) — 켜진 설치처만. 켜짐만 청록, 오류만 붉은색. 편집 칸 없음(.env 값) */}
      {company && (
        <p className="ip-guard__company">
          {ko.companyLabel} · {company.ready
            ? <b className="ip-guard__company-on">{ko.companyOn}</b>
            : <b className="ip-guard__company-error">{ko.companyError}</b>}
          {' · '}{ko.companyProvider(company.provider)}
          {' · '}{companyDay ? (company.ready ? ko.companyLast(companyDay) : ko.companyLastOk(companyDay)) : ko.companyNone}
        </p>
      )}
      <header className="ip-guard__head" id="allow">
        {/* 본문 안내 문단 대신 제목 `title`(03-decisions 13-264 ② · 리뷰 R-206) */}
        <h2 title={[ko.ipScopeHelp, ko.ipHelp, manage ? null : ko.ipReadOnly, ko.ipRecover].filter(Boolean).join(' ')}>{ko.ipTitle}</h2>
        <p className="ip-guard__scope">{ko.ipScope(dto.restricted.superadmins, dto.restricted.listed)}</p>
      </header>
      <IpGuardEditor dto={dto} canManage={manage} canAdd={canAddIpAllow(ctx)} />
      <BlockList blocks={blocks} release={canReleaseBlock(ctx)} logBase={canSeeLoginLog(ctx) ? `/${locale}/settings/login-log` : null} />
      {/* 비밀번호 최소 길이(13-338 · R-285) — 접속 보안 수정 권한만 바꾸고, 조회만 가능하면 값만 보인다. 범위 · 적용 시점은 제목 title 에 */}
      <section className="ip-guard__session" id="password" aria-label={ko.pwTitle}>
        <h2 title={ko.pwHelp(PASSWORD_MIN_FLOOR, PASSWORD_MIN_CEIL, PASSWORD_MIN_DEFAULT)}>{ko.pwTitle}</h2>
        {canSetPasswordLength(ctx)
          ? <PasswordLengthForm value={pwMin} />
          : <p className="ip-guard__session-value">{ko.pwValue(pwMin)}</p>}
      </section>
      {/* 멀티 디바이스(13-348 ② · R-292) — 같은 꼴. 수정 권한이 없으면 "켜짐" · "꺼짐" 만 */}
      <section className="ip-guard__session" id="multi-device" aria-label={ko.mdTitle}>
        <h2 title={ko.mdHelp}>{ko.mdTitle}</h2>
        {canSetPasswordLength(ctx)
          ? <MultiDeviceForm on={md.on} usersWithoutDevice={md.usersWithoutDevice} activeDevices={md.activeDevices}
              myDeviceIds={md.myDeviceIds} canRegister={canManagePermissions(ctx)} />
          : <p className="ip-guard__session-value">{ko.mdValue(md.on)}</p>}
      </section>
      {/* 인터넷 접속 통제(13-322 · R-274) — 기능 `internet-control` 이 켜졌을 때만. 수정 권한이 없으면 켜진 기준 이름만(없으면 "꺼짐") */}
      {ic && (
        <section className="ip-guard__session" id="internet-control" aria-label={ko.icTitle}>
          <h2 title={ko.icHelp}>{ko.icTitle}</h2>
          {canSetPasswordLength(ctx)
            ? <InternetControlForm basis={ic.basis} counts={{ keyRoles: ic.keyRoles, exporters: ic.exporters }} href={assetListHref(locale, { mark: 'internet' })} />
            : <p className="ip-guard__session-value">
                {(['keyRoles', 'exporters'] as const).filter((k) => ic.basis[k]).map((k) => common.internetControl[k]).join(' · ') || ko.icOff}
              </p>}
        </section>
      )}
      {/* 세션 정책은 표시만 한다 — 값은 코드에 고정(lib/auth.ts · proxy.ts, 07-permissions "세션 정책", 단계 U-6a) */}
      <section className="ip-guard__session" id="session" aria-label={ko.sessionTitle}>
        <h2 title={ko.sessionHelp}>{ko.sessionTitle}</h2>
        <p className="ip-guard__session-value">{sessionPolicyText()}</p>
      </section>
    </section>
  )
}
