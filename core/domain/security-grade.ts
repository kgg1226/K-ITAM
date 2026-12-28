/**
 * 보안 등급 — C · I · A 세 점수(각 1~3)의 **합**으로 정한다(2026-11-24, 03-decisions 7-2).
 * 7~9점 1등급 · 5~6점 2등급 · 3~4점 3등급. 화면에는 등급만 보이고 합계 점수는 보이지 않는다(06-glossary).
 */
export type CiaScore = 1 | 2 | 3
export type SecurityGrade = 1 | 2 | 3

const isScore = (n: number): n is CiaScore => n === 1 || n === 2 || n === 3

export function securityGrade(c: number, i: number, a: number): SecurityGrade {
  if (!isScore(c) || !isScore(i) || !isScore(a)) {
    throw new RangeError(`CIA 점수는 1 · 2 · 3 가운데 하나입니다: ${c} / ${i} / ${a}`)
  }
  return gradeOfSum(c + i + a)
}

/** 세 점수의 합(3~9)이 몇 등급인지 — 직무 화면의 점수 띠도 이 규칙으로 칠한다(리뷰 R-304) */
export function gradeOfSum(sum: number): SecurityGrade {
  if (sum >= 7) return 1
  if (sum >= 5) return 2
  return 3
}
