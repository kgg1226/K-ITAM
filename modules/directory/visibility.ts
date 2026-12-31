// 이 모듈이 가진 정보의 공개 범위 선언(07-permissions "정보 공개 범위" 기본값 표, 단계 U-4).
// 이름 · 소속 조직은 목록 그 자체라 이 표에 없다 — 숨길 수 없다(05-questions U4-2).
// 사람에게는 관리 책임자가 없어 관리 책임자 칸은 화면에서 "—" 다(05-questions X-7).
import type { FieldSpec } from '@/core/domain/auth/visibility'

export const fields = {
  email: {
    key: 'person.email', area: 'directory', label: '이메일', group: '임직원', order: 1, pii: true,
    description: '숨기면 자산 상세의 최근 이력에 수행자 이름만 표시합니다',
    defaults: { general: false, manager: true },
  },
  job: {
    key: 'person.job', area: 'job_grade', label: '직무 · 보안 등급', group: '임직원', order: 2,
    defaults: { general: false, manager: true },
  },
} as const satisfies Record<string, FieldSpec>

/**
 * `asset.holder` 의 **참조용 사본**(07-permissions "정보를 가진 모듈 밖에서 같은 정보를 보일 때", 05-questions U4-7).
 * 임직원 목록의 보유 자산 수는 자산 사용자에서 나온 값이라 `asset.holder` 를 따른다. 그 선언은 `lifecycle`(층 1)에 있어
 * 이 모듈(층 0)이 import 할 수 없으므로 같은 열쇠 · 항목 · 기본값을 여기 둔다. **`slot.ts` 로 넘기지 않는다** — 화면의
 * 줄도 저장값도 `lifecycle` 의 것 하나다. `tests/arch/visibility.test.ts` 가 두 값이 같은지 대조한다.
 */
export const assetHolderRef = {
  key: 'asset.holder', area: 'asset', defaults: { general: false, manager: true },
} as const satisfies Pick<FieldSpec, 'key' | 'area' | 'defaults'>

/**
 * `software.holder` 의 **참조용 사본**(03-decisions 13-18, 05-questions U12-17 (가)). 조직 구성원 표의 계정 수는 라이선스 사용자에서
 * 나온 값이라 `software.holder` 를 따른다. 그 선언은 `account`(층 1)에 있어 이 모듈(층 0)이 import 할 수 없으므로 같은 열쇠 · 항목 ·
 * 기본값을 여기 둔다 — `assetHolderRef` 와 같은 규칙이다. **`slot.ts` 로 넘기지 않는다.** `tests/arch/visibility.test.ts` 가 대조한다.
 */
export const accountHolderRef = {
  key: 'software.holder', area: 'software', defaults: { general: false, manager: true },
} as const satisfies Pick<FieldSpec, 'key' | 'area' | 'defaults'>
