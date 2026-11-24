import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { clientIp } from '@/core/http/client-ip'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { canAddIpAllow, canManageIpGuard } from '@/core/domain/auth/policy'
import { getIpGuard } from '../service'
import { ko } from '../locales/ko'
import { IpGuardEditor } from './ip-settings-form'

/**
 * IP 제한 설정(03-flows 2 · 07-permissions). 접속 보안 조회 권한이 있으면 연다. 허용 IP 추가는 접속 보안 수정,
 * 켜기 · 끄기 · 확인 · 지우기는 최고 관리자 전용이다(03-decisions 8-1) — 권한 없는 단추는 그리지 않는다.
 * 현재 IP 는 서버가 헤더에서 읽어 미리 채운다 — "현재 IP 자동 입력".
 */
export default async function IpSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const dto = await orNotFound(getIpGuard(ctx, clientIp(await headers())))
  const manage = canManageIpGuard(ctx)

  return (
    <section className="ip-guard">
      <Tabs items={tabsOf(ctx, '/settings/ip')} current="/settings/ip" locale={locale} />
      <header className="ip-guard__head">
        <h1>{ko.ipTitle}</h1>
        <p className="ip-guard__scope">{ko.ipScope(dto.restricted.superadmins, dto.restricted.listed)}</p>
        <p>{ko.ipScopeHelp} {ko.ipHelp}</p>
        {!manage && <p className="form-help">{ko.ipReadOnly}</p>}
      </header>
      <IpGuardEditor dto={dto} canManage={manage} canAdd={canAddIpAllow(ctx)} />
      <p className="form-help">{ko.ipRecover}</p>
    </section>
  )
}
