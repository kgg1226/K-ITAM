import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { importsOf, pickImport, tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { ImportKinds } from '@/core/ui/import-kinds'
import { ko } from '../locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.importTitle }

/**
 * CSV 가져오기 — 자산 화면의 탭(screens/integrity "가져오기 공통", flows/integrity 14-0, 03-decisions 13-387 · 리뷰 R-322).
 * 제목 → 종류 선택 → 종류 화면(단계 네 칸부터) 순서. 종류는 core 의 모음 함수(`importsOf`)로 받고 다른 모듈을 import 하지 않는다.
 * `?kind=` 가 없거나 가져올 수 없는 종류이면 가능한 첫 종류, 가능한 종류가 없으면 권한 없음(404).
 */
export default async function ImportListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const searchParams = await props.searchParams
  const kinds = await importsOf(ctx)
  const raw = searchParams.kind
  const now = pickImport(kinds, Array.isArray(raw) ? raw[0] : raw)
  if (!now) notFound()
  const { default: Kind } = await now.load()

  return (
    <section className="import-hub">
      <Tabs items={tabsOf(ctx, '/import')} current="/import" locale={locale} />
      <PageHead title={ko.importTitle} />
      {kinds.length > 1 && (
        <ImportKinds locale={locale} kinds={kinds.map((k) => ({ kind: k.kind, label: k.label }))} current={now.kind} label={ko.importKindLabel} />
      )}
      <Kind key={now.kind} ctx={ctx} locale={locale} searchParams={searchParams} />
    </section>
  )
}
