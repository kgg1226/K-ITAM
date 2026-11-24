// 권한 화면의 계산 — 순수 함수만(절대 규칙 5). 07-permissions "실제 권한 — 더하기만 한다", 03-flows 22.
import { AREAS, MAX_LEVEL, NO_PERMS, type Area, type Level, type Perms } from './ctx'

export type GrantMap = Partial<Record<Area, 1 | 2 | 3>>

/**
 * 화면이 고른 실제 권한(항목마다 단계)에서 **개별 추가 권한**을 얻는다. 그룹에서 받은 단계보다 높은 칸만 개별 줄이 된다.
 * 그룹보다 낮게 고른 칸은 `lowered` 로 돌려준다 — **개인별로 낮출 수 없다**(07-permissions). 낮추려면 그룹을 바꾼다.
 * 최고 단계를 넘는 칸은 `overMax` 로 돌려준다 — 저장하지 않는다(03-decisions 7-1).
 */
export function grantsFor(
  desired: Readonly<Partial<Record<Area, number>>>,
  fromGroups: Perms,
): { grants: GrantMap; lowered: Area[]; overMax: Area[] } {
  const grants: GrantMap = {}
  const lowered: Area[] = []
  const overMax: Area[] = []
  for (const a of AREAS) {
    const want = desired[a] ?? fromGroups[a]
    if (!Number.isInteger(want) || want < 0 || want > MAX_LEVEL[a]) {
      overMax.push(a)
      continue
    }
    if (want < fromGroups[a]) lowered.push(a)
    else if (want > fromGroups[a]) grants[a] = want as 1 | 2 | 3
  }
  return { grants, lowered, overMax }
}

/** 단계마다 항목 수 — 사용자별 권한의 "삭제 4 · 수정 3 · 조회 4 · 없음 2". */
export function levelCounts(p: Perms): { delete: number; edit: number; read: number; none: number } {
  const n = { delete: 0, edit: 0, read: 0, none: 0 }
  for (const a of AREAS) {
    const lv = p[a]
    if (lv === 3) n.delete++
    else if (lv === 2) n.edit++
    else if (lv === 1) n.read++
    else n.none++
  }
  return n
}

/** 두 실제 권한의 차이 — 바뀐 항목만, 항목 순서대로. 그룹 구성 변경의 "저장 전 확인" 이 쓴다(03-flows 22). */
export function diffPerms(before: Perms, after: Perms): { area: Area; before: Level; after: Level }[] {
  return AREAS.filter((a) => before[a] !== after[a]).map((a) => ({ area: a, before: before[a], after: after[a] }))
}

/** 그룹의 항목별 단계를 저장할 줄로 — 없음(0)은 줄을 두지 않는다. 최고 단계를 넘는 칸이 있으면 그 항목을 돌려준다. */
export function groupRows(levels: Readonly<Partial<Record<Area, number>>>): { rows: { area: Area; level: 1 | 2 | 3 }[]; overMax: Area[] } {
  const rows: { area: Area; level: 1 | 2 | 3 }[] = []
  const overMax: Area[] = []
  for (const a of AREAS) {
    const lv = levels[a] ?? 0
    if (!Number.isInteger(lv) || lv < 0 || lv > MAX_LEVEL[a]) overMax.push(a)
    else if (lv > 0) rows.push({ area: a, level: lv as 1 | 2 | 3 })
  }
  return { rows, overMax }
}

/** 줄 목록을 항목 → 단계 표로(없는 항목은 0). */
export function levelsOf(rows: Iterable<{ area: string; level: number }>): Perms {
  const out: Record<Area, Level> = { ...NO_PERMS }
  for (const r of rows) if ((AREAS as readonly string[]).includes(r.area)) out[r.area as Area] = r.level as Level
  return out
}
