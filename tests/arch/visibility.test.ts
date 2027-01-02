// 정보 공개 범위의 정본은 07-permissions "정보 공개 범위" 의 기본값 표다(단계 U-4). 모듈이 slot.ts 로 넘긴 선언
// (`modules/<이름>/visibility.ts`)이 그 표와 같은지 본다 — 열쇠 · 묶음 · 항목 · 기본값 · 가진 모듈.
// 표만 고치거나 선언만 고치면 여기서 빨개진다. 비용 정보가 기본 공개로 바뀌는 일도 여기서 잡힌다(03-decisions 7-6).
import { describe, expect, it } from 'vitest'
import type { FieldSpec } from '@/core/domain/auth/visibility'
import { slots } from '@/modules'
import { fields as lifecycleFields } from '@/modules/lifecycle/visibility'
import { fields as accountFields, forecastRef } from '@/modules/account/visibility'
import { fields as costFields } from '@/modules/cost/visibility'
import { accountHolderRef, assetHolderRef } from '@/modules/directory/visibility'
import { readDoc } from './doc-text'

type Row = { key: string; group: string; general: boolean; manager: boolean; area: string; module: string }

/** 07 기본값 표의 줄. 묶음 칸이 비면 위 줄의 묶음이다. */
export function tableRows(md: string): Row[] {
  const at = md.indexOf('### 정보 공개 범위')
  if (at < 0) throw new Error('07-permissions 에서 "정보 공개 범위" 절을 찾지 못했다')
  const head = md.indexOf('| 묶음 | 정보 (키) |', at)
  if (head < 0) throw new Error('07-permissions 에서 기본값 표의 머리를 찾지 못했다')
  const lines = md.slice(head).split('\n')
  const rows: Row[] = []
  let group = ''
  for (const l of lines.slice(2)) {
    if (!l.startsWith('|')) break
    const c = l.split('|').map((x) => x.trim().replace(/\*\*/g, ''))
    if (c[1]) group = c[1]
    const key = /`([a-zA-Z]+\.[a-zA-Z]+)`/.exec(c[2] ?? '')?.[1]
    if (!key) throw new Error(`열쇠를 읽지 못한 줄: ${l}`)
    const seen = (w: string | undefined) => {
      if (w === '보임') return true
      if (w === '숨김') return false
      throw new Error(`"${key}" 의 기본값 "${w}" 를 읽지 못했다`)
    }
    rows.push({ key, group, general: seen(c[3]), manager: seen(c[4]), area: c[5]!, module: c[6]! })
  }
  return rows
}

const declared = (): Row[] =>
  slots.flatMap((s) =>
    (s.visibility ?? []).map((f: FieldSpec) => ({
      key: f.key, group: f.group, general: f.defaults.general, manager: f.defaults.manager, area: f.area, module: s.id,
    })),
  )

const byKey = (rows: Row[]) => [...rows].sort((a, b) => a.key.localeCompare(b.key))

describe('정보 공개 범위 — 모듈 선언이 07-permissions 기본값 표와 같다', () => {
  const md = readDoc('docs/design/07-permissions.md')

  it('표 18줄과 선언 18줄이 열쇠 · 묶음 · 기본값 · 항목 · 가진 모듈까지 같다', () => {
    const table = tableRows(md)
    expect(table).toHaveLength(18)
    expect(byKey(declared())).toEqual(byKey(table))
  })

  it('비용 정보(항목 cost)는 모두 기본 숨김이다 — 일반 사용자 · 관리 책임자 둘 다(03-decisions 7-6)', () => {
    const cost = declared().filter((r) => r.area === 'cost')
    expect(cost.map((r) => r.key).sort()).toEqual([
      'cost.amount', 'cost.dashHardware', 'cost.dashSoftware', 'cost.forecast', 'cost.purchase', 'cost.replacement', 'software.planPrice',
    ])
    for (const r of cost) expect([r.key, r.general, r.manager]).toEqual([r.key, false, false])
  })

  it('조회 권한이 있는 사람에게도 숨길 수 있는 정보는 07 의 그 절이 적은 것뿐이다(리뷰 R-426)', () => {
    const line = md.split('\n').find((l) => l.startsWith('**조회 권한이 있는 사람에게도 숨기는 정보**'))
    const written = /대상은 ((?:`[a-zA-Z.]+`(?: · )?)+)/.exec(line ?? '')?.[1]
    expect(written, '07-permissions 에서 "대상은 `키`" 를 찾지 못했다').toBeTruthy()
    const only = slots.flatMap((x) => (x.visibility ?? []).filter((f: FieldSpec) => f.readersOnly).map((f) => f.key))
    expect(only).toEqual([...written!.matchAll(/`([^`]+)`/g)].map((m) => m[1]))
  })

  it('검사가 일한다 — 기본값 하나를 바꾼 표 · 줄이 빠진 표를 잡는다', () => {
    const flipped = md.replace('| | 시리얼 `asset.serial` | 숨김 |', '| | 시리얼 `asset.serial` | 보임 |')
    expect(flipped).not.toBe(md)
    expect(byKey(declared())).not.toEqual(byKey(tableRows(flipped)))
    const dropped = md.replace(/\| \| 시리얼 `asset\.serial`[^\n]*\n/, '')
    expect(tableRows(dropped)).toHaveLength(17)
  })
})

describe('참조용 사본 — 아래 층이 위 층 정보의 파생값을 보일 때(07-permissions, 05-questions U4-7)', () => {
  const pick = (f: Pick<FieldSpec, 'key' | 'area' | 'defaults'>) => ({ key: f.key, area: f.area, defaults: f.defaults })

  it('directory 의 asset.holder 사본이 lifecycle 의 선언과 열쇠 · 항목 · 기본값까지 같다', () => {
    expect(pick(assetHolderRef)).toEqual(pick(lifecycleFields.holder))
  })

  it('directory 의 software.holder 사본이 account 의 선언과 열쇠 · 항목 · 기본값까지 같다(03-decisions 13-18 — 조직 구성원 표의 계정 수)', () => {
    expect(pick(accountHolderRef)).toEqual(pick(accountFields.holder))
  })

  it('account 의 cost.forecast 사본이 cost 의 선언과 열쇠 · 항목 · 기본값 · readersOnly 까지 같다(리뷰 R-426 — 소프트웨어 수정의 내년 예상 인상률)', () => {
    expect({ ...pick(forecastRef), readersOnly: forecastRef.readersOnly }).toEqual({ ...pick(costFields.forecast), readersOnly: costFields.forecast.readersOnly })
  })

  it('사본은 slot 으로 넘어가지 않는다 — 화면의 줄과 저장값은 가진 모듈의 것 하나다', () => {
    const directory = slots.find((s) => s.id === 'directory')!
    expect((directory.visibility ?? []).map((f) => f.key)).not.toContain('asset.holder')
    expect((directory.visibility ?? []).map((f) => f.key)).not.toContain('software.holder')
    expect(declared().filter((r) => r.key === 'asset.holder').map((r) => r.module)).toEqual(['lifecycle'])
    expect(declared().filter((r) => r.key === 'software.holder').map((r) => r.module)).toEqual(['account'])
    expect(declared().filter((r) => r.key === 'cost.forecast').map((r) => r.module)).toEqual(['cost'])
  })

  it('검사가 일한다 — 기본값이 어긋난 사본을 잡는다', () => {
    const drifted = { ...assetHolderRef, defaults: { general: true, manager: true } }
    expect(pick(drifted)).not.toEqual(pick(lifecycleFields.holder))
    const driftedAccount = { ...accountHolderRef, area: 'cost' as const }
    expect(pick(driftedAccount)).not.toEqual(pick(accountFields.holder))
  })
})
