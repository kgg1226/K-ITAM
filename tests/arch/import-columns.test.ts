import { describe, expect, it } from 'vitest'
import { ATTR_PREFIX, COLUMNS, EXPORT_ONLY_COLUMNS, IGNORED_COLUMNS, IGNORED_GROUPS, OLD_COLUMNS } from '@/modules/integrity/rules'
import { tagCount } from '@/core/ui/import-guide'
import { RESERVED_ATTR_KEYS, RESERVED_ATTR_LABELS, reservedAttrError } from '@/modules/classification/rules'
import { readDoc } from './doc-text'
import { ko as integrityKo } from '@/modules/integrity/locales/ko'
import { common } from '@/core/locales/ko'

/**
 * CSV 가 바꾸는 칸 — 03-flows 14 "가져오는 칸" · "빼는 칸"(2026-11-07 결정).
 *
 * 사고 상태·실사 미확인·CIA 점수·관리 책임자·구매가·취득일은 각자의 흐름(판정·실사·할당·이관 확인·비용)으로만 바뀐다. 가져오기 칸에 하나라도
 * 섞이면 두 번 확인하는 분실 판정이나 직무 등급 상속을 CSV 한 줄로 건너뛴다. 그래서 열 목록의 정본을
 * 문서의 표로 두고 코드가 그 표와 같은지 본다 — 한쪽만 고치면 빨개진다.
 */

const md = readDoc('docs/design/03-flows.md')

/** "### 가져오는 칸" 절 안의 표 둘 — 빼는 칸, 열 이름. 첫 칸을 읽는다. */
function tables(): { excluded: string[]; columns: string[] } {
  const section = /### 가져오는 칸\n([\s\S]*?)\n### /.exec(md)
  if (!section) throw new Error('03-flows.md 에서 "가져오는 칸" 절을 찾지 못했다')
  const blocks = section[1]!.split(/\n\s*\n/).filter((b) => b.trim().startsWith('|'))
  const firstCells = (b: string) =>
    b.split('\n').slice(2).map((l) => l.split('|')[1]?.trim() ?? '').filter(Boolean)
  const excludedBlock = blocks.find((b) => b.includes('| 빼는 칸 |'))
  const columnBlock = blocks.find((b) => b.includes('| 열 이름 |'))
  if (!excludedBlock || !columnBlock) throw new Error('"빼는 칸" 표나 "열 이름" 표를 찾지 못했다')
  return {
    // "기밀성 · 무결성 · 가용성" 처럼 한 줄에 여럿을 적은 행은 나눈다
    excluded: firstCells(excludedBlock).flatMap((c) => c.split('·').map((x) => x.trim())),
    // "OS 제품 · OS 릴리스 · OS 에디션" 처럼 한 줄에 여럿을 적은 행은 나눈다
    columns: firstCells(columnBlock).flatMap((c) => c.split('·').map((x) => x.replace(/`/g, '').trim())),
  }
}

describe('CSV 가 바꾸는 칸은 03-flows 14 의 표와 같다', () => {
  const { excluded, columns } = tables()

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(excluded).toEqual([
      '사고 상태', '관리 책임자', '구매가', '취득일', '기밀성', '무결성', '가용성', 'OS 상세 버전 기록일', '실사 미확인',
      '사용자 조직', '사용자 직책', 'OS', '속성',
    ])
    expect(columns.length).toBeGreaterThan(10)
  })

  it('예전 머리는 문서가 적은 것만 — 03-flows 14 의 그 줄에 "예전 머리" 로 적혀 있고, 가리키는 머리가 가져오는 열이다(13-97 · R-52)', () => {
    for (const [old, now] of Object.entries(OLD_COLUMNS)) {
      expect(Object.keys(COLUMNS), `${old} 가 가리키는 ${now} 가 가져오는 열이 아니다`).toContain(now)
      const line = md.split('\n').find((l) => l.startsWith('|') && l.split('|')[1]!.includes(now))
      expect(line, `03-flows 14 에 ${now} 줄이 없다`).toBeDefined()
      expect(line!, `03-flows 14 의 ${now} 줄이 예전 머리 "${old}" 를 적지 않았다`).toContain(`"${old}"`)
    }
  })

  it('가져오는 열 이름이 문서와 같다 — 속성 열 포함', () => {
    const doc = columns.filter((c) => !c.startsWith(ATTR_PREFIX)).sort()
    expect(Object.keys(COLUMNS).sort()).toEqual(doc)
    expect(columns.some((c) => c.startsWith(ATTR_PREFIX)), '속성 열이 문서 표에 없다').toBe(true)
  })

  it('빼는 칸은 가져오는 열에 없고, 미리보기가 알릴 목록에는 있다', () => {
    for (const x of excluded) {
      expect(Object.keys(COLUMNS), `${x} 가 가져오는 열에 들어 있다`).not.toContain(x)
      expect(Object.keys(IGNORED_COLUMNS), `${x} 를 미리보기가 알리지 않는다`).toContain(x)
    }
  })

  it('화면의 숫자 태그(형식 태그 줄)가 문서와 같다 — "변경하지 않는 필드" 는 빼는 칸의 위치별 묶음, "운영 상태 값" 은 폐기를 뺀 운영 상태(R-323 · R-415)', () => {
    const more = (label: string) => {
      const tag = integrityKo.importGuide.tags.find((t) => typeof t !== 'string' && t.label === label)
      if (!tag || typeof tag === 'string') throw new Error(`형식 태그 "${label}" 이 없다`)
      return tag.items
    }
    const fields = more('변경하지 않는 필드')
    expect(fields).toBe(IGNORED_GROUPS)
    expect(tagCount(fields)).toBe(excluded.length)
    expect(IGNORED_GROUPS.flatMap((g) => g.names).sort()).toEqual([...excluded].sort())
    expect(more('운영 상태 값').every((x) => typeof x === 'string')).toBe(true)
    const ops = Object.entries(common.opStatus).filter(([code]) => code !== 'DISPOSED').map(([, label]) => label)
    expect([...more('운영 상태 값')].sort()).toEqual(ops.sort())
  })

  it('가져오는 칸에 사고·실사·CIA·관리 책임자·구매 칸이 없다', () => {
    const fields = Object.values(COLUMNS) as string[]
    for (const f of [
      'incidentStatus', 'auditUnchecked', 'cia', 'ciaC', 'ciaI', 'ciaA', 'ciaSource',
      'managerId', 'managerPendingId', 'managerEmail', 'purchasePrice', 'purchasedAt',
    ]) {
      expect(fields).not.toContain(f)
    }
  })
})

/**
 * 속성의 예약 키 · 라벨(02-data-model "attr_def", 05-questions U9-1 (가)). 속성 라벨이 CSV 의 열 이름과 같으면 어느 쪽이
 * 정본인지 알 수 없다 — **CSV 열 이름 전부가 예약 라벨**이어야 하고, 02 의 표와 코드의 목록이 같아야 한다.
 */
describe('속성 예약 키 · 라벨은 02-data-model 의 표 · CSV 열 이름과 같다', () => {
  const dm = readDoc('docs/design/02-data-model.md')
  const row = (name: string) => {
    const line = dm.split('\n').find((l) => l.startsWith(`| ${name} |`))
    if (!line) throw new Error(`02-data-model.md 에서 "${name}" 줄을 찾지 못했다`)
    return line.split('|')[2]!.split('·').map((x) => x.replace(/`/g, '').trim()).filter(Boolean)
  }

  it('예약 키 목록이 문서와 같다', () => {
    expect([...RESERVED_ATTR_KEYS].sort()).toEqual(row('예약 키').sort())
  })

  it('예약 라벨 목록이 문서와 같다', () => {
    expect([...RESERVED_ATTR_LABELS].sort()).toEqual(row('예약 라벨').sort())
  })

  it('CSV 의 열 이름(가져오는 칸 · 빼는 칸)은 모두 속성 라벨로 쓸 수 없다 — 내보내기 전용 열은 예외(R-415)', () => {
    // 예전 머리(13-97 · R-52)도 가져오기가 같은 칸으로 받으므로 속성 라벨로 쓸 수 없다
    const ignored = Object.keys(IGNORED_COLUMNS).filter((c) => !EXPORT_ONLY_COLUMNS.includes(c))
    for (const col of [...Object.keys(COLUMNS), ...ignored, ...Object.keys(OLD_COLUMNS)]) {
      expect(reservedAttrError({ label: col }), `${col} 을 속성 라벨로 쓸 수 있다`).not.toBeNull()
    }
  })

  it('내보내기 전용 열(사용자 조직 · 사용자 직책 · OS · 속성)은 예약 라벨이 아니다 — 같은 이름의 속성은 `속성:` 열로 들어온다(R-415)', () => {
    expect([...EXPORT_ONLY_COLUMNS]).toEqual(['사용자 조직', '사용자 직책', 'OS', '속성'])
    for (const col of EXPORT_ONLY_COLUMNS) {
      expect(reservedAttrError({ label: col }), `${col} 이 예약 라벨이 되었다`).toBeNull()
      expect(Object.keys(IGNORED_COLUMNS)).toContain(col)
    }
  })
})
