import type { ImportKindProps } from '@/core/slots'
import { kstToday } from '@/core/domain/day'
import { TRAINING_IMPORT_COLUMNS, trainingTemplateFilename } from '../rules'
import { TrainingImportFlow } from './training-import-flow'

/**
 * 가져오기 종류 "교육 이수"(03-flows 34 · flows/integrity 14-0 · 리뷰 R-238 · R-322). 권한(`directory` 수정)은 등록의 `can` 이 보고,
 * api 가 다시 본다. 묶음 · 이력 · 되돌리기가 없다.
 */
export default function TrainingImportKind({ locale }: ImportKindProps) {
  return (
    <div className="people-import">
      <TrainingImportFlow locale={locale} columns={[...TRAINING_IMPORT_COLUMNS]} filename={trainingTemplateFilename(kstToday())} />
    </div>
  )
}
