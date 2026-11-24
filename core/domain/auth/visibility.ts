// 정보 공개 범위의 선언 모양(07-permissions "정보 공개 범위", 04-architecture "모듈이 core 에 맡기는 것").
// 순수 타입과 값만 둔다 — 외부 라이브러리도 모듈도 import 하지 않는다(절대 규칙 5).
import type { Area } from './ctx'

/**
 * 묶음과 그 순서. **core 가 정한다** — 모듈 등록 순서로 모으면 시안과 다른 순서가 된다(05-questions U2-3).
 * 07-permissions 기본값 표의 순서다.
 */
export const VISIBILITY_GROUPS = ['소프트웨어', '하드웨어 자산', '공용 계정', '임직원', '대시보드'] as const
export type VisibilityGroup = (typeof VISIBILITY_GROUPS)[number]

/**
 * 한 정보의 공개 범위 선언. **그 정보를 가진 모듈이** `visibility.ts` 에 적고 `slot.ts` 로 넘긴다.
 * 모듈을 지우면 그 줄도 사라진다.
 */
export type FieldSpec = {
  /** `'asset.holder'` 처럼 `<묶음>.<이름>`. 저장값(`app_setting.visibility`)의 열쇠다 — 모듈끼리 겹치지 않는다 */
  key: string
  /** 이 항목의 조회 권한이 있으면 늘 보인다(07-permissions 기본값 표의 "항목" 칸) */
  area: Area
  /** 최고 관리자 설정 › 정보 공개 범위에 보이는 이름 */
  label: string
  group: VisibilityGroup
  /** 묶음 안의 순서 */
  order: number
  /** 줄 아래의 설명 — 시안의 대시보드 줄처럼 무엇이 함께 따르는지 적을 때 */
  description?: string
  /** 저장값이 없을 때. 일반 사용자 · 그 객체의 관리 책임자(07-permissions — 열쇠 이름은 U4-6) */
  defaults: { general: boolean; manager: boolean }
  /** 개인정보 — 공개로 바꾸면 저장 전에 한 번 더 확인한다 */
  pii?: boolean
}

/** 묶음 순서 → 묶음 안 순서로 늘어놓는다. 같은 자리면 열쇠 이름으로 — 늘 같은 순서가 나오게. */
export function sortFields<F extends Pick<FieldSpec, 'group' | 'order' | 'key'>>(fields: readonly F[]): F[] {
  const g = (f: F) => VISIBILITY_GROUPS.indexOf(f.group)
  return [...fields].sort((a, b) => g(a) - g(b) || a.order - b.order || a.key.localeCompare(b.key))
}
