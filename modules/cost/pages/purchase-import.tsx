import type { ImportKindProps } from '@/core/slots'
import { kstToday } from '@/core/domain/day'
import { PURCHASE_TEMPLATE_COLUMNS, purchaseTemplateFilename } from '../rules'
import { countPurchaseBlank } from '../service'
import { ko } from '../locales/ko'
import { PurchaseImportFlow } from './purchase-import-flow'

/**
 * 가져오기 종류 "구매 정보"(03-flows 14-2 · flows/integrity 14-0 · 03-decisions 13-254, 리뷰 R-192 · R-322). 권한(`cost` 수정)은 등록의
 * `can` 이 보고, service · api 가 다시 본다. 묶음 · 이력 · 되돌리기가 없다.
 */
export default async function PurchaseImportKind({ ctx, locale }: ImportKindProps) {
  const blank = await countPurchaseBlank(ctx)
  return (
    <div className="purchase-import">
      <PurchaseImportFlow
        locale={locale}
        columns={[...PURCHASE_TEMPLATE_COLUMNS]}
        unread={[...ko.purchaseImport.unread]}
        blank={blank}
        filename={purchaseTemplateFilename(kstToday())}
      />
    </div>
  )
}
