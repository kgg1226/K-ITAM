import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { canManageDirectory } from '@/core/domain/auth/policy'
import { kstToday } from '@/core/domain/day'
import { TRAINING_IMPORT_COLUMNS, trainingTemplateFilename } from '../rules'
import { ko } from '../locales/ko'
import { TrainingImportFlow } from './training-import-flow'

/**
 * 교육 이수 가져오기(03-flows 34, screens "임직원 목록" 더 보기(⋯), 리뷰 R-238, 기준 그림 pledge-training-1217).
 * 임직원 가져오기와 같은 네 단계 · 건수 줄. 묶음 · 이력 · 되돌리기가 없다. `directory` 수정 권한이 없으면 없는 화면이다(404).
 */
export default async function TrainingImportPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManageDirectory(ctx)) notFound()
  const { locale } = await props.params

  return (
    <section className="people-import">
      <Tabs items={tabsOf(ctx, '/people')} current="/people" locale={locale} />
      <PageHead title={ko.trainingImportTitle} desc={<Link href={`/${locale}/people`}>{ko.peopleImportBack}</Link>} />
      <TrainingImportFlow locale={locale} columns={[...TRAINING_IMPORT_COLUMNS]} filename={trainingTemplateFilename(kstToday())} />
    </section>
  )
}
