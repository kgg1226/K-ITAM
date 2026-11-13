import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { clientIp } from '@/core/http/client-ip'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { getIpGuard } from '../service'
import { ko } from '../locales/ko'
import { IpGuardEditor } from './ip-settings-form'

/**
 * IP 제한 설정. 시스템 운영자에게만 걸리는 제한이고 시스템 운영자만 연다(03-flows 2 · 07-permissions).
 * 현재 IP 는 서버가 헤더에서 읽어 미리 채운다 — "현재 IP 자동 입력".
 */
export default async function IpSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const dto = await orNotFound(getIpGuard(ctx, clientIp(await headers())))

  return (
    <section className="ip-guard">
      <Tabs items={tabsOf(ctx, '/settings/ip')} current="/settings/ip" locale={locale} />
      <header className="ip-guard__head">
        <h1>{ko.ipTitle}</h1>
        <p className="ip-guard__scope">{ko.ipScope}</p>
        <p>{ko.ipHelp}</p>
      </header>
      <IpGuardEditor dto={dto} />
      <p className="form-help">{ko.ipRecover}</p>
    </section>
  )
}
