// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// CSV 예시 파일(03-flows 14 "예시 파일", 05-questions U9-1 · U9-2 (가), 단계 U-9).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, NotFound } from '@/core/domain/errors'
import { parseCsv } from '@/core/domain/csv/parse'
import { kstToday } from '@/core/domain/day'
import { createAttrDef, createClass, updateAttrDef } from '@/modules/classification/service'
import { registerAsset, updateAsset } from '@/modules/lifecycle/service'
import { applyImport, createImport, getImportPreview, getImportTemplate, getImportTemplatePlan } from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** 하드웨어 › 노트북 › 개발용 · 하드웨어 › 모니터. 노트북의 속성은 두 말단이 물려받는다. */
async function tree() {
  const hw = await createClass(admin, { parentId: null, name: '하드웨어', code: 'HW' })
  const nb = await createClass(admin, { parentId: hw.id, name: '노트북', code: 'NB' })
  const dev = await createClass(admin, { parentId: nb.id, name: '개발용', code: 'NBD' })
  const mon = await createClass(admin, { parentId: hw.id, name: '모니터', code: 'MON' })
  await createAttrDef(admin, { classId: hw.id, key: 'maker', label: '제조사', type: 'text', required: true, options: null })
  await createAttrDef(admin, { classId: nb.id, key: 'ram', label: '메모리', type: 'select', required: true, options: ['8 GB', '16 GB'] })
  await createAttrDef(admin, { classId: nb.id, key: 'mdm', label: 'MDM 등록', type: 'boolean', required: false, options: null })
  await createAttrDef(admin, { classId: dev.id, key: 'disk_enc', label: '디스크 암호화', type: 'boolean', required: true, options: null })
  await createAttrDef(admin, { classId: mon.id, key: 'inch', label: '크기', type: 'number', required: false, options: null })
  return { hw, nb, dev, mon }
}

describe('예시 파일 다운로드', () => {
  it('분류 둘을 고르면 두 분류의 속성 열이 겹치지 않고 한 번씩 들어간다 — 물려받은 속성 포함', async () => {
    const { dev, mon } = await tree()
    const file = await getImportTemplate(admin, [dev.id, mon.id])
    const [header, example, ...rest] = parseCsv(file.body.replace(/^﻿/, ''))
    expect(rest).toEqual([])
    const attrCols = header!.filter((h) => h.startsWith('속성:'))
    expect(attrCols).toEqual(['속성:maker', '속성:ram', '속성:mdm', '속성:disk_enc', '속성:inch'])
    expect(new Set(header).size).toBe(header!.length)
    expect(header!.slice(0, 13)).toEqual([
      '자산번호', '시리얼', '이름', '분류', '모델', 'OS 제품', 'OS 릴리스', 'OS 에디션', 'OS 상세 버전', '무상 수리 만료', '내용연수 만료', '운영 상태', '사용자',
    ])
    // 예시 행 하나 — 처음 고른 분류(개발용)의 코드 · 그 분류의 속성만 채움
    const cell = (h: string) => example![header!.indexOf(h)]
    expect([cell('자산번호'), cell('이름'), cell('분류')]).toEqual(['예시-0001', '예시 자산', 'NBD'])
    expect([cell('속성:maker'), cell('속성:ram'), cell('속성:mdm'), cell('속성:disk_enc'), cell('속성:inch')]).toEqual(['예시', '8 GB', '예', '예', ''])
    expect(file.filename).toBe(`자산 가져오기 예시_NBD-MON_${kstToday()}.csv`)
    expect(file.body.startsWith('﻿')).toBe(true)
    expect(file.body).toContain('\r\n')
  })

  it('화면 칸 — 말단만 경로로 보이고, 정한 곳은 자기 분류 이름 또는 "…에서 물려받음"', async () => {
    const { dev, mon } = await tree()
    const t = await getImportTemplatePlan(admin, [dev.id])
    expect(t.choices.map((c) => c.path)).toEqual(['하드웨어 › 노트북 › 개발용', '하드웨어 › 모니터'])
    expect(t.choices.map((c) => c.id)).toEqual([dev.id, mon.id])
    expect(t.attrs.map((a) => [a.column, a.source])).toEqual([
      ['속성:maker', '하드웨어에서 물려받음'], ['속성:ram', '노트북에서 물려받음'], ['속성:mdm', '노트북에서 물려받음'], ['속성:disk_enc', '개발용'],
    ])
    expect(t.attrs[1]).toMatchObject({ label: '메모리', format: '목록: 8 GB · 16 GB', required: true })
    // 모르는 id 는 화면에서 버린다
    const none = await getImportTemplatePlan(admin, ['00000000-0000-4000-8000-000000000000'])
    expect(none.selected).toEqual([])
    expect(none.filename).toBeNull()
  })

  it('상위 분류 · 빈 선택은 받지 않고, 가져오기 권한이 없으면 없는 것처럼 보인다', async () => {
    const { nb, dev } = await tree()
    await expect(getImportTemplate(admin, [nb.id])).rejects.toThrow(Invalid)
    await expect(getImportTemplate(admin, [])).rejects.toThrow(Invalid)
    await expect(getImportTemplate(user, [dev.id])).rejects.toThrow(NotFound)
  })

  it('받은 파일을 그대로 올리면 "예시 행 1건 건너뜀" 만 나오고 오류가 없다', async () => {
    const { dev, mon } = await tree()
    const file = await getImportTemplate(admin, [dev.id, mon.id])
    const { id } = await createImport(admin, { filename: file.filename, bytes: new TextEncoder().encode(file.body) })
    const p = await getImportPreview(admin, id)
    expect(p.examples).toBe(1)
    expect(p.rows).toEqual([])
    expect(p.counts).toEqual({ created: 0, updated: 0, unchanged: 0, conflict: 0, error: 0 })
    expect(p.unknown).toEqual([])
    expect(p.ignored).toEqual([])
  })

  it('예시 행을 본떠 채운 행은 형식대로 들어간다 — 예 · 아니요 · 숫자', async () => {
    const { dev, mon } = await tree()
    const file = await getImportTemplate(admin, [dev.id, mon.id])
    const [header, example] = parseCsv(file.body.replace(/^﻿/, ''))
    const row = (over: Record<string, string>) => header!.map((h, i) => over[h] ?? (h === '자산번호' ? '' : example![i]!)).join(',')
    const { id } = await createImport(admin, {
      filename: 'filled.csv',
      bytes: new TextEncoder().encode([
        header!.join(','),
        example!.join(','),
        row({ 이름: '개발 노트북', '속성:mdm': '아니요', '속성:disk_enc': '예', '속성:inch': '' }),
        row({ 이름: '모니터', 분류: 'MON', '속성:ram': '', '속성:mdm': '', '속성:disk_enc': '', '속성:inch': '27' }),
      ].join('\n')),
    })
    const p = await getImportPreview(admin, id)
    expect(p.examples).toBe(1)
    expect(p.rows.map((r) => [r.rowNo, r.kind, r.errors])).toEqual([[3, 'NEW', []], [4, 'NEW', []]])
    await applyImport(admin, { batchId: id, version: p.batch.version })
    const nb = await prisma.asset.findFirstOrThrow({ where: { name: '개발 노트북' } })
    expect(nb.attrs).toEqual({ maker: '예시', ram: '8 GB', mdm: false, disk_enc: true })
    const m = await prisma.asset.findFirstOrThrow({ where: { name: '모니터' } })
    expect(m.attrs).toEqual({ maker: '예시', inch: 27 })
    expect(await prisma.asset.count({ where: { assetNo: { startsWith: '예시-' } } })).toBe(0)
  })
})

describe('예약 키 · 라벨 (02-data-model attr_def, 05-questions U9-1 (가))', () => {
  it('라벨이 "보증 만료일" 인 속성은 저장되지 않는다 — 띄어쓰기를 빼도', async () => {
    const { nb } = await tree()
    const before = await prisma.attrDef.count()
    for (const label of ['보증 만료일', '보증만료일']) {
      await expect(createAttrDef(admin, { classId: nb.id, key: 'warranty', label, type: 'date', required: false, options: null }))
        .rejects.toThrow(Invalid)
    }
    await expect(createAttrDef(admin, { classId: nb.id, key: 'warranty_until', label: '보증', type: 'date', required: false, options: null }))
      .rejects.toThrow(Invalid)
    expect(await prisma.attrDef.count()).toBe(before)
    expect(await prisma.changeLog.count({ where: { type: 'ATTR_CREATE', label: { contains: '보증' } } })).toBe(0)
  })

  it('라벨을 예약어로 고치지 못한다 — 다른 칸은 그대로 고친다', async () => {
    const { nb } = await tree()
    const ram = await prisma.attrDef.findFirstOrThrow({ where: { classId: nb.id, key: 'ram' } })
    await expect(updateAttrDef(admin, { id: ram.id, version: ram.version, label: '구매가' })).rejects.toThrow(Invalid)
    await updateAttrDef(admin, { id: ram.id, version: ram.version, label: '메모리 용량' })
    expect((await prisma.attrDef.findUniqueOrThrow({ where: { id: ram.id } })).label).toBe('메모리 용량')
  })
})

describe('"예시-" 로 시작하는 자산번호 (02-data-model asset.assetNo, 05-questions U9-2 (가))', () => {
  it('자산 수정에서 직접 적지 못한다', async () => {
    const { id } = await registerAsset(admin, {
      name: '노트북', serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
    await expect(updateAsset(admin, {
      id, version: a.version, assetNo: '예시-0002', name: a.name, serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })).rejects.toThrow(Invalid)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).assetNo).toBe(a.assetNo)
  })
})
