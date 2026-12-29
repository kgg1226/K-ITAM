import type { ImportKindProps } from '@/core/slots'
import { kstToday } from '@/core/domain/day'
import { PEOPLE_IMPORT_COLUMNS, peopleTemplateFilename } from '../rules'
import { ko } from '../locales/ko'
import { PeopleImportFlow } from './people-import-flow'

/**
 * 가져오기 종류 "임직원"(03-flows 14-1 · flows/integrity 14-0 · 리뷰 R-176 · R-322). 자산 › CSV 가져오기 탭이 그린다 —
 * 권한(`directory` 수정)은 등록의 `can` 이 보고, api 가 다시 본다. 묶음 · 이력 · 되돌리기가 없다 — 미리보기는 이 화면 안에서만 산다.
 */
export default function PeopleImportKind({ locale }: ImportKindProps) {
  return (
    <div className="people-import">
      <PeopleImportFlow
        locale={locale}
        columns={[...PEOPLE_IMPORT_COLUMNS]}
        optional={[...ko.peopleImportOptional]}
        filename={peopleTemplateFilename(kstToday())}
      />
    </div>
  )
}
