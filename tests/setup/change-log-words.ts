// DB 테스트 공통 설정 — 테스트 파일이 끝날 때마다 그 파일이 남긴 변경 기록(change_log)의 칸을 대조한다(03-decisions 13-413 ③ · 리뷰 R-367).
// 기록의 before · after 윗단 칸이 06-glossary-changes "항목 이름"(대상마다 다른 이름 포함)과 "보이지 않는 칸" 어디에도 없으면 실패한다 —
// 그 칸은 변경 이력의 펼친 표에 코드 이름으로 보이기 때문이다. 새 칸을 기록에 넣으면 두 표 중 하나에 한 줄 더한다.
// 이 afterAll 은 설정 파일에서 먼저 등록되므로(훅은 역순 실행) 각 파일의 afterAll 뒤, 다음 파일이 DB 를 비우기 전에 돈다.
import { afterAll } from 'vitest'
import { prisma } from '@/core/infra/db'
import { CHANGE_FIELD_WORDS, CHANGE_FIELD_WORDS_BY_ENTITY, CHANGE_HIDDEN_FIELDS } from '@/core/domain/change-words'

const known = (entity: string, key: string) =>
  Object.hasOwn(CHANGE_FIELD_WORDS, key) || CHANGE_HIDDEN_FIELDS.has(key)
  || (Object.hasOwn(CHANGE_FIELD_WORDS_BY_ENTITY, entity) && Object.hasOwn(CHANGE_FIELD_WORDS_BY_ENTITY[entity]!, key))

const keysOf = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.keys(v) : [])

afterAll(async () => {
  const rows = await prisma.changeLog.findMany({ select: { entity: true, type: true, before: true, after: true } })
  const bad = new Set<string>()
  for (const r of rows) {
    for (const k of [...keysOf(r.before), ...keysOf(r.after)]) if (!known(r.entity, k)) bad.add(`${r.entity}.${k} (${r.type})`)
  }
  if (bad.size > 0) {
    throw new Error(`변경 기록에 이름이 없는 칸 — 06-glossary-changes "항목 이름" 또는 "보이지 않는 칸" 에 더한다: ${[...bad].sort().join(', ')}`)
  }
})
