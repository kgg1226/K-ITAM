import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
// 화면 라벨은 런타임 값으로 읽는다 — 공유 라벨과 모듈 라벨에 흩어져 있다.
import { common } from '@/core/locales/ko'
import { ko as directory } from '@/modules/directory/locales/ko'
import { ko as ipGuard } from '@/modules/ip-guard/locales/ko'
import { ko as integrity } from '@/modules/integrity/locales/ko'
import { ko as inventoryAudit } from '@/modules/inventory-audit/locales/ko'
import { ko as evidence } from '@/modules/evidence/locales/ko'
import { ko as lifecycle } from '@/modules/lifecycle/locales/ko'

/**
 * 이름은 뜻을 담는다(rulebook 06-glossary, 2026-11-13).
 *
 * 상태값의 정본은 `docs/rulebook/06-glossary.md` 의 "상태값" 표다 — 값마다 화면의 말과 뜻을 적는다.
 * 그 표가 없던 동안 계정 상태 `CLOSED` 의 화면 말은 "해제됨" 이고 단추는 "해제", 결정문은 "해지됨" 이었다.
 * 변경 이력의 동작은 용어 결정이 "생성·편집" 인데 화면은 "추가·수정" 이었다. 어느 검사도 보지 않던 자리다.
 *
 * 글자로는 "이름이 뜻에 맞는가" 를 판정하지 못한다. 대신 **이름·화면의 말·뜻이 한 곳에 적혀 있고,
 * 스키마와 화면이 그 한 곳과 같다**는 것을 본다. 새 값을 더하면 표에 뜻부터 적어야 초록이 된다.
 */

const ROOT = process.cwd()
const DOC = 'docs/rulebook/06-glossary.md'
/** 화면에 나오지 않는 값의 "화면의 말". */
const NOT_SHOWN = '—'

type Row = { axis: string; value: string; label: string; meaning: string }

function glossary(): Row[] {
  const lines = readFileSync(join(ROOT, DOC), 'utf8').split('\n')
  const at = lines.findIndex((l) => l.trim() === '## 상태값')
  if (at < 0) throw new Error(`${DOC} 에서 "## 상태값" 을 찾지 못했다`)
  const start = lines.findIndex((l, i) => i > at && l.startsWith('|'))
  const table: string[][] = []
  for (let i = start; i < lines.length && lines[i]!.startsWith('|'); i++) {
    table.push(lines[i]!.split('|').slice(1, -1).map((c) => c.trim()))
  }
  const header = ['축', '값', '화면의 말', '뜻']
  if (table[0]!.join('|') !== header.join('|')) {
    throw new Error(`"상태값" 표의 머리 행이 바뀌었다(${table[0]!.join(' | ')}) — 이 가드의 칸 번호를 함께 고친다`)
  }
  return table.slice(2).map(([axis, value, label, meaning]) => {
    const a = /^`(\w+)`$/.exec(axis ?? '')
    const v = /^`([A-Z][A-Z0-9_]*)`$/.exec(value ?? '')
    if (!a || !v) throw new Error(`"상태값" 표의 줄을 읽지 못했다: ${axis} | ${value}`)
    return { axis: a[1]!, value: v[1]!, label: label ?? '', meaning: meaning ?? '' }
  })
}

/** 스키마 원본(.prisma)의 enum. 생성물을 보지 않는다(07-pitfalls 43). */
function schemaEnums(): Record<string, string[]> {
  const dir = join(ROOT, 'prisma/schema')
  const out: Record<string, string[]> = {}
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^enum\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
      out[m[1]!] = m[2]!.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter((l) => /^[A-Z]/.test(l))
    }
  }
  return out
}

/**
 * 축마다 화면 라벨이 있는 곳. 없는 축(`AuditRoundStatus`)은 표의 "화면의 말" 이 전부 `—` 여야 한다.
 * 새 축에 화면 라벨을 만들면 여기에 한 줄 더한다 — 빠뜨리면 아래 "라벨이 있는 곳을 모른다" 가 빨개진다.
 */
const SCREEN: Record<string, Record<string, string>> = {
  OpStatus: common.opStatus,
  IncidentStatus: common.incidentStatus,
  AccountStatus: common.accountStatus,
  SoftwareType: common.softwareType,
  ContractCycle: common.contractCycle,
  EolVerdict: common.eolVerdict,
  ChangeAction: common.changeAction,
  PersonStatus: directory.statusLabel,
  LoginResult: ipGuard.logResult,
  ImportStatus: integrity.importStatus,
  ConflictMatch: integrity.importMatch,
  AuditItemStatus: inventoryAudit.auditStatus,
  ExportOrigin: evidence.exportOrigin,
  CiaSource: lifecycle.ciaSource,
}

describe('용어집의 상태값 표 — 이름·화면의 말·뜻이 한 곳에 있고, 스키마와 화면이 그것과 같다', () => {
  const rows = glossary()
  const enums = schemaEnums()
  const axes = [...new Set(rows.map((r) => r.axis))]

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(rows.length, '"상태값" 표를 못 읽었다').toBeGreaterThan(40)
    expect(Object.keys(enums).length, '스키마에서 enum 을 못 읽었다').toBeGreaterThan(10)
    expect(Object.keys(SCREEN).length).toBeGreaterThan(10)
  })

  it('스키마의 enum 과 값이 표와 빠짐없이 같다 — 뜻을 적지 않은 값이 없다', () => {
    const bad: string[] = []
    for (const [name, values] of Object.entries(enums)) {
      const inDoc = rows.filter((r) => r.axis === name).map((r) => r.value)
      if (inDoc.length === 0) { bad.push(`${name}: 스키마에는 있는데 표에 없다`); continue }
      for (const v of values) if (!inDoc.includes(v)) bad.push(`${name}.${v}: 스키마에는 있는데 표에 없다 — 화면의 말과 뜻을 먼저 적는다`)
      for (const v of inDoc) if (!values.includes(v)) bad.push(`${name}.${v}: 표에는 있는데 스키마에 없다`)
    }
    for (const a of axes) if (!(a in enums)) bad.push(`${a}: 표에는 있는데 스키마에 그런 enum 이 없다`)
    const dup = rows.map((r) => `${r.axis}.${r.value}`).filter((k, i, all) => all.indexOf(k) !== i)
    expect([...bad, ...dup.map((k) => `${k}: 표에 두 번 있다`)]).toEqual([])
  })

  it('값마다 뜻이 적혀 있다', () => {
    // 뜻이 비면 이름만 남는다. 이름이 뜻을 담는지 볼 기준이 없어진다.
    const empty = rows.filter((r) => r.meaning.length < 2).map((r) => `${r.axis}.${r.value}`)
    expect(empty, '뜻이 비었다').toEqual([])
    const noLabel = rows.filter((r) => r.label === '').map((r) => `${r.axis}.${r.value}`)
    expect(noLabel, `화면의 말이 비었다 — 화면에 나오지 않으면 ${NOT_SHOWN} 를 적는다`).toEqual([])
  })

  it('화면의 말이 표와 같다 — 화면만 다른 말을 쓰지 않는다', () => {
    const bad: string[] = []
    for (const r of rows) {
      const map = SCREEN[r.axis]
      const shown = map?.[r.value] ?? ''
      if (r.label === NOT_SHOWN) {
        if (shown !== '') bad.push(`${r.axis}.${r.value}: 표는 "화면에 나오지 않음", 화면은 "${shown}"`)
      } else if (!map) {
        bad.push(`${r.axis}.${r.value}: 표의 화면 말은 "${r.label}" 인데 라벨이 있는 곳을 모른다 — 이 가드의 SCREEN 에 더한다`)
      } else if (shown !== r.label) {
        bad.push(`${r.axis}.${r.value}: 표는 "${r.label}", 화면은 "${shown || '(없음)'}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('화면 라벨에 표에 없는 상태값이 없다', () => {
    // 라벨 묶음에만 있고 enum 에 없는 열쇠 — 지운 값의 라벨이 남았거나 오타다.
    // `EolVerdict` 의 NONE 은 판정이 없을 때의 말이라 enum 에 없다. 그것만 둔다.
    const LABEL_ONLY: Record<string, string[]> = { EolVerdict: ['NONE'] }
    const bad: string[] = []
    for (const [axis, map] of Object.entries(SCREEN)) {
      const known = rows.filter((r) => r.axis === axis).map((r) => r.value)
      if (known.length === 0) { bad.push(`${axis}: 가드의 SCREEN 에는 있는데 표에 없다`); continue }
      for (const k of Object.keys(map)) {
        if (!known.includes(k) && !(LABEL_ONLY[axis] ?? []).includes(k)) bad.push(`${axis}.${k}: 화면 라벨에는 있는데 표에 없다`)
      }
    }
    expect(bad).toEqual([])
  })
})
