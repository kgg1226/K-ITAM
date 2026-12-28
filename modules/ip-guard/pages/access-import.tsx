import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeAccessLocation } from '@/core/domain/auth/policy'
import { accessLocationMode } from '@/core/app/settings/access-location'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { accessLocationHref } from '@/core/ui/links'
import { ko } from '../locales/ko'
import { AccessImportFlow } from './access-import-flow'
import { AccessCredit } from './access-rows'
import { findLastAccessSource } from '../service'

/**
 * 원격 접속 기록 가져오기(03-flows 30 "가져오기", screens "접속 위치", 리뷰 R-235). 첫 단계에 출처 칸(VPN · 보안 접속 서비스). 네 단계 · 건수 줄 "국내 · 해외 · 미등록 · 오류" — 임직원 가져오기(13-240)처럼
 * 미리보기는 이 화면 안에서만 살고 파일을 남기지 않는다. 로그인 이력 조회 권한이 없거나 꺼져 있으면 없는 화면이다(404).
 */
export default async function AccessImportPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canSeeAccessLocation(ctx) || !(await accessLocationMode()).on) notFound()
  const { locale } = await props.params
  return (
    <section className="people-import access-import">
      <Tabs items={tabsOf(ctx, '/settings/access-location')} current="/settings/access-location" locale={locale} />
      <PageHead title={ko.access.importTitle} desc={<Link href={accessLocationHref(locale)}>{ko.access.importBack}</Link>} />
      <AccessImportFlow locale={locale} lastSource={await findLastAccessSource(ctx)} />
      <AccessCredit />
    </section>
  )
}
