import type { SecurityGrade } from '@/core/domain/security-grade'
import { common } from '@/core/locales/ko'

/**
 * 보안 등급 꼬리표 — 1등급 붉음 · 2등급 호박 · 3등급 회색(screens.md "직무 및 보안 등급").
 * 직무 · 자산 화면이 함께 쓰므로 core 에 둔다. 색만으로 가르지 않는다 — 글자에 등급을 적는다.
 */
export function GradeTag({ grade }: { grade: SecurityGrade }) {
  return <span className={`grade grade--${grade}`}>{common.securityGrade(grade)}</span>
}
