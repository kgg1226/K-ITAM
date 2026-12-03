import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { clientIp } from '@/core/http/client-ip'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { canAddIpAllow, canManageIpGuard, canReleaseBlock, canSeeLoginLog } from '@/core/domain/auth/policy'
import { sessionPolicyText } from '@/core/domain/auth/session'
import { getIpGuard, listBlocks } from '../service'
import { ko } from '../locales/ko'
import { IpGuardEditor } from './ip-settings-form'
import { BlockList } from './block-list'

/**
 * 관리자 설정 › 접속 보안 탭(03-flows 2 · 3 · 07-permissions, screens.md "IP 제한 설정"). 접속 보안 조회 권한이 있으면 연다.
 * 허용 IP 추가 · 차단 해제는 접속 보안 수정, 켜기 · 끄기 · 확인 · 지우기는 최고 관리자 전용이다(03-decisions 8-1) — 권한 없는
 * 단추는 그리지 않는다. 현재 IP 는 서버가 헤더에서 읽어 미리 채운다 — "현재 IP 자동 입력". 자동 차단 목록은 아래에 둔다
 * (05-questions X-8 (ㄱ), 단계 U-6 — 로그인 이력에서 옮겼다).
 */
export default async function IpSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const [dto, blocks] = await orNotFound(Promise.all([getIpGuard(ctx, clientIp(await headers())), listBlocks(ctx)]))
  const head = await adminSettingsHead(ctx)
  const manage = canManageIpGuard(ctx)

  return (
    <section className="ip-guard settings">
      <AdminSettingsHead head={head} current="/settings/ip" locale={locale} />
      <header className="ip-guard__head" id="allow">
        <h2>{ko.ipTitle}</h2>
        <p className="ip-guard__scope">{ko.ipScope(dto.restricted.superadmins, dto.restricted.listed)}</p>
        <p>{ko.ipScopeHelp} {ko.ipHelp}</p>
        {!manage && <p className="form-help">{ko.ipReadOnly}</p>}
      </header>
      <IpGuardEditor dto={dto} canManage={manage} canAdd={canAddIpAllow(ctx)} />
      <p className="form-help">{ko.ipRecover}</p>
      <BlockList blocks={blocks} release={canReleaseBlock(ctx)} logBase={canSeeLoginLog(ctx) ? `/${locale}/settings/login-log` : null} />
      {/* 세션 정책은 표시만 한다 — 값은 코드에 고정(lib/auth.ts · proxy.ts, 07-permissions "세션 정책", 단계 U-6a) */}
      <section className="ip-guard__session" id="session" aria-label={ko.sessionTitle}>
        <h2>{ko.sessionTitle}</h2>
        <p className="ip-guard__session-value">{sessionPolicyText()}</p>
        <p className="form-help">{ko.sessionHelp}</p>
      </section>
    </section>
  )
}
