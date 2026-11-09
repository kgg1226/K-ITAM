// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, NotFound } from '@/core/domain/errors'
import { createSoftware } from '@/modules/account/service'
import { createContract } from '@/modules/cost/service'
import {
  ATTACHMENT_MAX_BYTES, createAttachment, deleteAttachment, getAttachmentFile, listAttachments, registerAsset,
} from '../service'

/** 행을 못 만들면 올린 파일도 지우는지 보려고 이력 기록을 일부러 실패시키는 스위치. */
const fault = vi.hoisted(() => ({ failLog: false }))
vi.mock('@/core/app/record/change-log', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/change-log')>()
  return {
    ...real,
    writeChangeLog: async (...args: Parameters<typeof real.writeChangeLog>) => {
      if (fault.failLog) throw new Error('이력 기록 실패 (테스트가 일부러 냄)')
      return real.writeChangeLog(...args)
    },
  }
})

const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

beforeEach(cleanDb)
afterEach(() => { fault.failLog = false })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const bytes = (s: string) => new TextEncoder().encode(s)

async function asset() {
  return registerAsset(admin, {
    name: '노트북', serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}

async function contract() {
  const sw = await createSoftware(admin, { name: `SW ${Math.random().toString(36).slice(2, 8)}`, vendor: null, type: 'SAAS', note: null })
  return createContract(admin, {
    name: '연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })
}

describe('자산 첨부 (03-flows 16)', () => {
  it('관리자가 올리면 목록에 뜨고, 파일은 FileStore 에, 이력은 ATTACHMENT_ADD', async () => {
    const a = await asset()
    const { id } = await createAttachment(admin, { target: { assetId: a.id }, filename: '구매 영수증.pdf', bytes: bytes('%PDF') })
    expect((await listAttachments(admin, { assetId: a.id })).map((x) => [x.id, x.filename, x.size])).toEqual([[id, '구매 영수증.pdf', 4]])
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id } })
    expect(await prisma.storedFile.count({ where: { key: row.fileKey } })).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'ATTACHMENT_ADD', entityId: id } })).toBe(1)
  })

  it('자산 첨부는 전사 공개 — 일반 사용자도 보고 받는다. 올리기·지우기는 못 한다', async () => {
    const a = await asset()
    const { id } = await createAttachment(admin, { target: { assetId: a.id }, filename: 'a.txt', bytes: bytes('hello') })
    expect(await listAttachments(user, { assetId: a.id })).toHaveLength(1)
    const f = await getAttachmentFile(user, id)
    expect([f.filename, new TextDecoder().decode(f.bytes)]).toEqual(['a.txt', 'hello'])
    await expect(createAttachment(user, { target: { assetId: a.id }, filename: 'b.txt', bytes: bytes('x') })).rejects.toThrow(NotFound)
    await expect(deleteAttachment(user, { id })).rejects.toThrow(NotFound)
  })

  it('지우면 행·파일이 사라지고 ATTACHMENT_DELETE 가 남는다', async () => {
    const a = await asset()
    const { id } = await createAttachment(admin, { target: { assetId: a.id }, filename: 'a.txt', bytes: bytes('x') })
    const key = (await prisma.attachment.findUniqueOrThrow({ where: { id } })).fileKey
    await deleteAttachment(admin, { id })
    expect(await prisma.attachment.count()).toBe(0)
    expect(await prisma.storedFile.count({ where: { key } })).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'ATTACHMENT_DELETE', entityId: id } })).toBe(1)
    await expect(getAttachmentFile(admin, id)).rejects.toThrow(NotFound)
  })

  it('파일 이름은 경로를 떼고 보이지 않는 글자를 지운다', async () => {
    const a = await asset()
    const { id } = await createAttachment(admin, { target: { assetId: a.id }, filename: '../../etc/pass\u0000wd.txt', bytes: bytes('x') })
    expect((await getAttachmentFile(admin, id)).filename).toBe('passwd.txt')
  })

  it('빈 파일·10MB 초과·없는 자산은 받지 않는다', async () => {
    const a = await asset()
    await expect(createAttachment(admin, { target: { assetId: a.id }, filename: 'e', bytes: new Uint8Array(0) })).rejects.toThrow(Invalid)
    await expect(createAttachment(admin, { target: { assetId: a.id }, filename: 'big', bytes: new Uint8Array(ATTACHMENT_MAX_BYTES + 1) })).rejects.toThrow(Invalid)
    await expect(createAttachment(admin, { target: { assetId: crypto.randomUUID() }, filename: 'x', bytes: bytes('x') })).rejects.toThrow(NotFound)
    expect(await prisma.storedFile.count()).toBe(0)
  })

  it('행을 만들지 못하면 올린 파일도 지운다', async () => {
    const a = await asset()
    fault.failLog = true
    await expect(createAttachment(admin, { target: { assetId: a.id }, filename: 'a.txt', bytes: bytes('x') })).rejects.toThrow(/이력 기록 실패/)
    expect(await prisma.attachment.count()).toBe(0)
    expect(await prisma.storedFile.count()).toBe(0)
  })
})

describe('계약 첨부 — 금액이 적혀 있어 비용 권한을 따른다 (07-permissions)', () => {
  it('관리자는 올리고 받는다', async () => {
    const c = await contract()
    const { id } = await createAttachment(admin, { target: { contractId: c.id }, filename: '계약서.pdf', bytes: bytes('%PDF') })
    expect(await listAttachments(admin, { contractId: c.id })).toHaveLength(1)
    expect((await getAttachmentFile(admin, id)).filename).toBe('계약서.pdf')
  })

  it('일반 사용자에게는 없는 것과 같다 — id 를 알아도 404', async () => {
    const c = await contract()
    const { id } = await createAttachment(admin, { target: { contractId: c.id }, filename: '계약서.pdf', bytes: bytes('%PDF') })
    await expect(listAttachments(user, { contractId: c.id })).rejects.toThrow(NotFound)
    await expect(getAttachmentFile(user, id)).rejects.toThrow(NotFound)
    await expect(deleteAttachment(user, { id })).rejects.toThrow(NotFound)
  })

  it('없는 계약에 붙이면 404 이고 파일도 남지 않는다', async () => {
    await expect(createAttachment(admin, { target: { contractId: crypto.randomUUID() }, filename: 'x', bytes: bytes('x') })).rejects.toThrow(NotFound)
    expect(await prisma.storedFile.count()).toBe(0)
  })
})
