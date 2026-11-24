export type Role = 'USER' | 'ADMIN' | 'SUPERADMIN'

export type Ctx = {
  userId: string
  role: Role
  /** 임직원 레코드와 연결된 계정만 값이 있다. 자기 자산 판정에 쓴다. */
  personId: string | null
}

/**
 * 권한 항목(07-permissions "항목", 열셋). **U-2 에서 먼저 둔다** — 정보 공개 범위 선언(`FieldSpec`)이
 * "이 항목의 조회 권한이 있으면 늘 보인다" 를 적으려면 항목 이름이 있어야 한다(05-questions U2-3).
 * 실제 권한(`perms`)을 `Ctx` 에 싣는 것은 U-3 이 한다.
 */
export const AREAS = [
  'asset', 'loss', 'software', 'cost', 'export', 'directory', 'job_grade',
  'classification', 'change_log', 'login_log', 'company', 'notify', 'access_security',
] as const
export type Area = (typeof AREAS)[number]
