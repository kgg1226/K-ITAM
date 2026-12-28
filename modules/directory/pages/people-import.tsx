import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { canManageDirectory } from '@/core/domain/auth/policy'
import { kstToday } from '@/core/domain/day'
import { PEOPLE_IMPORT_COLUMNS, peopleTemplateFilename } from '../rules'
import { ko } from '../locales/ko'
import { PeopleImportFlow } from './people-import-flow'

/**
 * 임직원 CSV 가져오기(03-flows 14-1, screens "임직원 목록" 더 보기(⋯), 리뷰 R-176, 기준 그림 people-import-1214).
 * 자산 가져오기와 같은 네 단계 · 건수 줄이지만 묶음 · 이력 · 되돌리기가 없다 — 미리보기는 이 화면 안에서만 산다.
 * `directory` 수정 권한이 없으면 없는 화면이다(404).
 */
export default async function PeopleImportPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManageDirectory(ctx)) notFound()
  const { locale } = await props.params

  return (
    <section className="people-import">
      <Tabs items={tabsOf(ctx, '/people')} current="/people" locale={locale} />
      <PageHead title={ko.peopleImportTitle} desc={<Link href={`/${locale}/people`}>{ko.peopleImportBack}</Link>}>
        <p className="form-help">{ko.peopleImportHelp}</p>
      </PageHead>
      <PeopleImportFlow
        locale={locale}
        columns={[...PEOPLE_IMPORT_COLUMNS]}
        optional={[...ko.peopleImportOptional]}
        filename={peopleTemplateFilename(kstToday())}
      />
    </section>
  )
}
