import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { canManageCost } from '@/core/domain/auth/policy'
import { kstToday } from '@/core/domain/day'
import { PURCHASE_TEMPLATE_COLUMNS, purchaseTemplateFilename } from '../rules'
import { countPurchaseBlank } from '../service'
import { ko } from '../locales/ko'
import { PurchaseImportFlow } from './purchase-import-flow'

/**
 * 구매 정보 가져오기(03-flows 14-2, screens "비용·계약" 더 보기(⋯), 03-decisions 13-254, 리뷰 R-192). 임직원 가져오기와 같은 네 단계 ·
 * 건수 줄이고 묶음 · 이력 · 되돌리기가 없다. 화면 글은 이름 · 건수 · 오류 이유만(13-247). `cost` 수정 권한이 없으면 없는 화면이다(404).
 */
export default async function PurchaseImportPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManageCost(ctx)) notFound()
  const { locale } = await props.params
  const blank = await countPurchaseBlank(ctx)

  return (
    <section className="purchase-import">
      <Tabs items={tabsOf(ctx, '/costs')} current="/costs" locale={locale} />
      <PageHead title={ko.purchaseImport.title} desc={<Link href={`/${locale}/costs`}>{ko.purchaseImport.back}</Link>} />
      <PurchaseImportFlow
        locale={locale}
        columns={[...PURCHASE_TEMPLATE_COLUMNS]}
        unread={[...ko.purchaseImport.unread]}
        blank={blank}
        filename={purchaseTemplateFilename(kstToday())}
      />
    </section>
  )
}
