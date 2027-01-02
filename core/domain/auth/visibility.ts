// 정보 공개 범위의 선언 모양(07-permissions "정보 공개 범위", 04-architecture "모듈이 core 에 맡기는 것").
// 순수 타입과 값만 둔다 — 외부 라이브러리도 모듈도 import 하지 않는다(절대 규칙 5).
import type { Area, VisibilityValue } from './ctx'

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
  /**
   * 항목 조회 권한이 있는 사람에게도 숨길 수 있는 정보(07-permissions "조회 권한이 있는 사람에게도 숨기는 정보"). 그 정보의 화면이
   * 항목 조회 권한부터 요구하므로 일반 사용자 · 관리 책임자 칸은 "—" 이고, 마지막 칸이 "항상 보임" 대신 스위치다. 기본은 보임.
   */
  readersOnly?: true
  /** 개인정보 — 공개로 바꾸면 저장 전에 한 번 더 확인한다 */
  pii?: boolean
}

/** 묶음 순서 → 묶음 안 순서로 늘어놓는다. 같은 자리면 열쇠 이름으로 — 늘 같은 순서가 나오게. */
export function sortFields<F extends Pick<FieldSpec, 'group' | 'order' | 'key'>>(fields: readonly F[]): F[] {
  const g = (f: F) => VISIBILITY_GROUPS.indexOf(f.group)
  return [...fields].sort((a, b) => g(a) - g(b) || a.order - b.order || a.key.localeCompare(b.key))
}

/**
 * 관리 책임자 칸이 없는 묶음 — 사람과 대시보드에는 관리 책임자를 가진 객체가 없다(05-questions X-7).
 * 화면은 그 칸을 "—" 로 그리고, 판정은 객체를 넘기지 않으므로 일반 사용자 칸만 본다.
 */
export const UNMANAGED_GROUPS: readonly VisibilityGroup[] = ['임직원', '대시보드']

const isValue = (v: unknown): v is VisibilityValue =>
  typeof v === 'object' && v !== null &&
  typeof (v as Record<string, unknown>).general === 'boolean' &&
  typeof (v as Record<string, unknown>).manager === 'boolean'

/**
 * `app_setting.visibility` 를 읽는다. 모양이 맞는 줄만 남긴다 — 틀린 줄은 없는 것으로 보고 모듈의 기본값을 쓴다.
 * 비용 정보처럼 기본이 숨김인 줄이 틀린 값 때문에 열리지 않게 한다.
 */
export function parseVisibility(raw: unknown): Record<string, VisibilityValue> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, VisibilityValue> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!isValue(v)) continue
    out[k] = { general: v.general, manager: v.manager, ...(typeof v.reader === 'boolean' ? { reader: v.reader } : {}) }
  }
  return out
}
