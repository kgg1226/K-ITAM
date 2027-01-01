// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 설정 service 와 core/app/access 의 집행을 함께 본다 — 같은 표를 두 쪽이 나눠 고친다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid, NeedsConfirm, NotFound } from '@/core/domain/errors'
import { invalidateBlocks, invalidateGuard, isAllowlisted, isBlockedIp, isOutsideAllowlist, loadGuard } from '@/core/app/access/guard'
import { onSignIn } from '@/core/app/access/sign-in'
import { BURST_LIMIT, createAutoBlock, isBurst, noteSignInAttempt, resetBurst } from '@/core/app/access/burst'
import { disableIpGuardFromShell, releaseBlockFromShell } from '@/core/app/access/recover'
import { shouldSuggestIpGuard } from '@/core/app/access/notice'
import { IP_GUIDE, dismissGuide, restoreGuide } from '@/core/app/settings/prefs'
import {
  GRACE_MS, confirmIpGuard, createIpAllow, deleteIpAllow, escalateBlock, getIpGuard,
  listLoginLogs, listLoginLogsForExport, listBlocks, releaseBlock, updateIpGuard,
} from '../service'
import { kstToday } from '@/core/domain/day'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

/** 이력 기록을 일부러 실패시키는 스위치 — 기록이 실패하면 변경도 되돌아가는지 본다(05-test). */
const logFault = vi.hoisted(() => ({ on: false }))
vi.mock('@/core/app/record/change-log', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/change-log')>()
  return {
    ...real,
    writeChangeLog: async (...args: Parameters<typeof real.writeChangeLog>) => {
      if (logFault.on) throw new Error('이력 기록 실패 (테스트가 일부러 냄)')
      return real.writeChangeLog(...args)
    },
  }
})

const sup: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

const HOME = '203.0.113.7'
const AWAY = '198.51.100.9'

async function reset() {
  await cleanDb()
  invalidateGuard()
  invalidateBlocks()
  resetBurst()
}
beforeEach(reset)
afterEach(() => { logFault.on = false })
afterAll(async () => { await reset(); await prisma.$disconnect() })

const logs = (type: string) => prisma.changeLog.findMany({ where: { type }, orderBy: { at: 'asc' } })

/** 현재 IP 를 목록에 넣고 켠다. 유예 중 상태가 된다. */
async function turnOn(ip = HOME) {
  await createIpAllow(sup, { cidr: ip }, ip)
  const { version } = await getIpGuard(sup, ip)
  await updateIpGuard(sup, { enabled: true, version }, ip)
}

describe('IP 제한 — 시스템 운영자만 다룬다 (07-permissions)', () => {
  it('관리자에게는 화면도 쓰기도 없는 것과 같다 — 404', async () => {
    await expect(getIpGuard(admin, HOME)).rejects.toThrow(NotFound)
    await expect(createIpAllow(admin, { cidr: HOME }, HOME)).rejects.toThrow(NotFound)
    await expect(updateIpGuard(admin, { enabled: true, version: 0 }, HOME)).rejects.toThrow(NotFound)
    await expect(listLoginLogs(admin)).rejects.toThrow(NotFound)
    await expect(listBlocks(admin)).rejects.toThrow(NotFound)
  })
})

describe('IP 제한 — 저장 전 검증 (03-flows 2)', () => {
  it('현재 IP 가 목록에 없으면 켜지 않는다', async () => {
    await createIpAllow(sup, { cidr: AWAY }, HOME)
    await expect(updateIpGuard(sup, { enabled: true, version: 0 }, HOME)).rejects.toThrow(Invalid)
    expect((await getIpGuard(sup, HOME)).state).toBe('OFF')
  })

  it('현재 IP 를 모르면 켜지 않는다 — X-Real-IP 가 없는 환경', async () => {
    await createIpAllow(sup, { cidr: HOME }, null)
    await expect(updateIpGuard(sup, { enabled: true, version: 0 }, null)).rejects.toThrow(/알 수 없어/)
  })

  it('켜진 상태에서 자기 IP 를 빼는 삭제는 거부하고 아무것도 바꾸지 않는다', async () => {
    await turnOn()
    const { entries } = await getIpGuard(sup, HOME)
    const before = await logs('IP_ALLOW_REMOVE')
    await expect(deleteIpAllow(sup, entries[0]!.id, HOME)).rejects.toThrow(Invalid)
    expect(await prisma.ipAllowlist.count()).toBe(1)
    expect(await logs('IP_ALLOW_REMOVE')).toHaveLength(before.length)
  })

  it('주소는 정규화해 저장하고 같은 대역은 두 번 받지 않는다', async () => {
    await createIpAllow(sup, { cidr: '10.1.2.3/24' }, HOME)
    expect((await getIpGuard(sup, HOME)).entries[0]!.cidr).toBe('10.1.2.0/24')
    await expect(createIpAllow(sup, { cidr: '10.1.2.0/24' }, HOME)).rejects.toThrow(Conflict)
    await expect(createIpAllow(sup, { cidr: '0.0.0.0/0' }, HOME)).rejects.toThrow(Invalid)
  })

  it('화면이 열릴 때 현재 IP 가 /32 로 미리 채워진다', async () => {
    const dto = await getIpGuard(sup, HOME)
    expect(dto.suggestedCidr).toBe(`${HOME}/32`)
    expect(dto.currentIpAllowed).toBe(false)
  })
})

describe('IP 제한 — 15분 유예와 자동 원복 (완료 조건)', () => {
  it('켜면 유예 중이 되고 15분 뒤가 마감이다', async () => {
    const t0 = Date.now()
    await turnOn()
    const s = await prisma.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    expect(s.enabled).toBe(true)
    expect(s.confirmedAt).toBeNull()
    expect(s.pendingUntil!.getTime() - t0).toBeGreaterThanOrEqual(GRACE_MS - 1000)
    expect(s.pendingUntil!.getTime() - t0).toBeLessThanOrEqual(GRACE_MS + 5000)
    expect((await getIpGuard(sup, HOME)).state).toBe('PENDING')
    expect((await logs('IP_GUARD_UPDATE')).at(-1)!.actorId).toBe(sup.userId)
  })

  it('확인하지 않고 15분이 지나면 저절로 꺼지고, 누가 껐는지(system) 남는다', async () => {
    await turnOn()
    await prisma.ipSetting.update({ where: { id: 1 }, data: { pendingUntil: new Date(Date.now() - 1000) } })
    invalidateGuard()

    expect((await loadGuard()).enabled).toBe(false)
    const s = await prisma.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    expect(s.enabled).toBe(false)
    expect(s.pendingUntil).toBeNull()

    const auto = (await logs('IP_GUARD_UPDATE')).filter((l) => l.source === 'system')
    expect(auto).toHaveLength(1)
    expect(auto[0]!.actorId).toBeNull()

    // 두 번 불러도 한 번만 끄고 한 번만 남긴다
    invalidateGuard()
    await loadGuard()
    expect((await logs('IP_GUARD_UPDATE')).filter((l) => l.source === 'system')).toHaveLength(1)
  })

  it('확인하면 유지되고, 만료 시각이 지나도 꺼지지 않는다', async () => {
    await turnOn()
    const { version } = await getIpGuard(sup, HOME)
    await confirmIpGuard(sup, { version }, HOME)
    expect((await getIpGuard(sup, HOME)).state).toBe('ON')
    expect(await logs('IP_GUARD_CONFIRM')).toHaveLength(1)

    invalidateGuard()
    expect((await loadGuard(new Date(Date.now() + GRACE_MS * 2))).enabled).toBe(true)
  })

  it('확인한 뒤에도 목록에서 지우면 유예가 다시 걸린다 — 장치가 1회용이 되지 않게', async () => {
    await turnOn()
    await confirmIpGuard(sup, { version: (await getIpGuard(sup, HOME)).version }, HOME)
    const { id } = await createIpAllow(sup, { cidr: '10.0.0.0/8', note: '지사' }, HOME)
    await deleteIpAllow(sup, id, HOME, { confirmed: true })
    const s = await prisma.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    expect(s.confirmedAt).toBeNull()
    expect(s.pendingUntil).not.toBeNull()
    expect((await getIpGuard(sup, HOME)).state).toBe('PENDING')
  })

  it('켜진 상태의 추가는 유예를 다시 걸지 않는다 — 목록을 넓힐 뿐 아무도 잠그지 못한다(05-questions U3-11)', async () => {
    await turnOn()
    await confirmIpGuard(sup, { version: (await getIpGuard(sup, HOME)).version }, HOME)
    await createIpAllow(sup, { cidr: '10.0.0.0/8', note: '지사' }, HOME)
    const s = await prisma.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    expect(s.confirmedAt).not.toBeNull()
    expect((await getIpGuard(sup, HOME)).state).toBe('ON')
  })

  it('접속 보안을 넘겨받은 사람은 보고 · 추가하고 · 차단을 풀지만, 켜기 · 끄기 · 확인 · 지우기는 못 한다(03-decisions 8-1)', async () => {
    const del = asCtx('u-delegate', { access_security: 2 })
    await turnOn()
    const v = (await getIpGuard(del, HOME)).version
    // 추가로는 아무도 잠기지 않는다 — 넘겨받은 사람이 목록 밖에 있어도 넣을 수 있고, 유예도 그대로다
    const { id } = await createIpAllow(del, { cidr: '10.0.0.0/8' }, AWAY)
    expect((await getIpGuard(del, HOME)).state).toBe('PENDING')
    await expect(confirmIpGuard(del, { version: v }, HOME)).rejects.toThrow(Forbidden)
    await expect(updateIpGuard(del, { enabled: false, version: v }, HOME)).rejects.toThrow(Forbidden)
    await expect(deleteIpAllow(del, id, HOME)).rejects.toThrow(Forbidden)
    expect((await listBlocks(del)).active).toEqual([])
    // 조회만 받은 사람은 볼 수만 있다
    const viewer = asCtx('u-viewer', { access_security: 1 })
    await expect(createIpAllow(viewer, { cidr: '10.9.0.0/16' }, HOME)).rejects.toThrow(Forbidden)
    expect((await getIpGuard(viewer, HOME)).entries.length).toBe(2)
  })

  it('꺼진 상태에서 목록을 고치면 유예를 걸지 않는다', async () => {
    await createIpAllow(sup, { cidr: HOME }, HOME)
    const s = await prisma.ipSetting.findUnique({ where: { id: 1 } })
    expect(s?.pendingUntil ?? null).toBeNull()
  })

  it('끄기는 유예 없이 바로 끈다', async () => {
    await turnOn()
    await updateIpGuard(sup, { enabled: false, version: (await getIpGuard(sup, HOME)).version }, HOME)
    const s = await prisma.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    expect([s.enabled, s.pendingUntil, s.confirmedAt]).toEqual([false, null, null])
  })

  it('확인은 유예 중일 때만 누를 수 있다', async () => {
    await expect(confirmIpGuard(sup, { version: 0 }, HOME)).rejects.toThrow(Conflict)
  })

  it('오래된 화면의 version 으로는 바꾸지 못한다', async () => {
    await createIpAllow(sup, { cidr: HOME }, HOME)
    const { version } = await getIpGuard(sup, HOME)
    await updateIpGuard(sup, { enabled: true, version }, HOME)
    await expect(updateIpGuard(sup, { enabled: false, version }, HOME)).rejects.toThrow(Conflict)
  })

  it('이력 기록이 실패하면 켜기도 되돌아간다 (절대 규칙 6)', async () => {
    await createIpAllow(sup, { cidr: HOME }, HOME)
    const { version } = await getIpGuard(sup, HOME)
    logFault.on = true
    await expect(updateIpGuard(sup, { enabled: true, version }, HOME)).rejects.toThrow(/이력 기록 실패/)
    // 설정 행이 아직 없을 수도 있다(처음 고칠 때 만든다). 있든 없든 켜져 있으면 안 된다.
    expect((await prisma.ipSetting.findUnique({ where: { id: 1 } }))?.enabled ?? false).toBe(false)
  })

  it('이력 기록이 실패하면 목록 추가도 되돌아간다', async () => {
    logFault.on = true
    await expect(createIpAllow(sup, { cidr: HOME }, HOME)).rejects.toThrow(/이력 기록 실패/)
    expect(await prisma.ipAllowlist.count()).toBe(0)
  })
})

describe('IP 제한은 시스템 운영자에게만 걸린다 (03-flows 2)', () => {
  it('목록 밖의 시스템 운영자는 막히고, 같은 IP 의 관리자·직원은 막히지 않는다', async () => {
    await turnOn()
    invalidateGuard()
    expect(await isOutsideAllowlist({ userId: 's', role: 'SUPERADMIN' }, AWAY)).toBe(true)
    expect(await isOutsideAllowlist({ userId: 's', role: 'SUPERADMIN' }, HOME)).toBe(false)
    // 지정하지 않은 사용자는 어디서든 들어온다 — 옛 ADMIN 역할 문자열도 일반 사용자로 읽는다
    expect(await isOutsideAllowlist({ userId: 'a', role: 'ADMIN' }, AWAY)).toBe(false)
    expect(await isOutsideAllowlist({ userId: 'u', role: 'USER' }, AWAY)).toBe(false)
  })

  it('목록 밖 시스템 운영자 로그인은 비밀번호가 맞아도 거부하고 기기를 등록하지 않는다', async () => {
    await turnOn()
    invalidateGuard()
    const v = await onSignIn({
      ip: AWAY, userAgent: 'curl/8', email: 'boss@example.com',
      ok: true, userId: sup.userId, role: 'SUPERADMIN', sessionToken: 't1', deviceToken: null,
    })
    expect(v.deny).toBe(true)
    const row = await prisma.loginLog.findFirstOrThrow()
    expect([row.result, row.failReason, row.deviceId]).toEqual(['BLOCKED', 'IP_NOT_ALLOWED', null])
    expect(await prisma.deviceCookie.count()).toBe(0)
  })
})

describe('로그인 이력과 기기 쿠키 (03-flows 1)', () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

  it('실패는 입력한 이메일과 사유로 남는다 — 화면은 등록되지 않은 아이디를 가려서만 보인다(13-42)', async () => {
    await onSignIn({ ip: HOME, userAgent: ua, email: 'who@example.com', ok: false, reason: 'INVALID_EMAIL_OR_PASSWORD' })
    expect(await prisma.loginLog.findFirstOrThrow()).toMatchObject({ attemptedId: 'who@example.com', result: 'FAIL', failReason: 'INVALID_EMAIL_OR_PASSWORD' })
    const [r] = await listLoginLogs(sup)
    expect(r).toMatchObject({ account: null, maskedId: 'who***@example.com', ip: HOME, tag: 'UNKNOWN_ID', device: null })
  })

  it('내보내기 창구는 기간의 두 끝이 다 맞아야 한다 — 틀리거나 한쪽이면 전부를 돌려주지 않고 거부(리뷰 63)', async () => {
    await onSignIn({ ip: HOME, userAgent: ua, email: 'who@example.com', ok: false, reason: 'INVALID_EMAIL_OR_PASSWORD' })
    for (const bad of [{ from: '', to: '' }, { from: '2026-02-30', to: '2026-03-01' }, { from: '2026-11-01', to: '' }, { from: 'x', to: 'y' }]) {
      await expect(listLoginLogsForExport(sup, { ...bad, limit: 10 })).rejects.toThrow(Invalid)
    }
    const today = kstToday()
    const rows = await listLoginLogsForExport(sup, { from: today, to: today, limit: 10 })
    // 원문 칸이 없다 — 가린 값만
    expect(rows).toEqual([expect.objectContaining({ maskedId: 'who***@example.com', result: '실패' })])
    expect(JSON.stringify(rows)).not.toContain('who@example.com')
  })

  it('세션 토큰 원문은 남기지 않는다 — 해시만', async () => {
    await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: 'u1', role: 'USER', sessionToken: 'raw-token', deviceToken: null })
    const row = await prisma.loginLog.findFirstOrThrow()
    expect(row.sessionHash).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(row)).not.toContain('raw-token')
  })

  it('처음 보는 기기는 등록되고 "새 기기" 로 표시된다. 같은 쿠키로 다시 오면 새 기기가 아니다', async () => {
    const first = await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: 'u1', role: 'USER', sessionToken: 'a', deviceToken: null })
    expect(first.deny).toBe(false)
    const token = (first as { setDeviceToken: string | null }).setDeviceToken!
    expect(token).toBeTruthy()
    const device = await prisma.deviceCookie.findFirstOrThrow()
    expect(device.tokenHash).not.toBe(token)
    expect(device.label).toBe('Chrome · Windows')

    const again = await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: 'u1', role: 'USER', sessionToken: 'b', deviceToken: token })
    expect((again as { setDeviceToken: string | null }).setDeviceToken).toBeNull()
    expect(await prisma.deviceCookie.count()).toBe(1)

    const rows = await listLoginLogs(sup)
    expect(rows.map((r) => r.newDevice)).toEqual([false, true]) // 최근 것이 위
    expect(rows[0]!.device).toBe('Chrome · Windows')
  })

  it('남의 기기 쿠키는 내 기기로 치지 않는다', async () => {
    const a = await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: 'u1', role: 'USER', sessionToken: 'a', deviceToken: null })
    const token = (a as { setDeviceToken: string | null }).setDeviceToken!
    const b = await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: 'u2', role: 'USER', sessionToken: 'b', deviceToken: token })
    expect((b as { setDeviceToken: string | null }).setDeviceToken).not.toBeNull()
    expect(await prisma.deviceCookie.count()).toBe(2)
  })

  it('시스템 운영자의 새 기기만 알린다 — 추가 확인 대신 (2026-11-07)', async () => {
    await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: 'u1', role: 'USER', sessionToken: 'a', deviceToken: null })
    expect(await prisma.notificationLog.count({ where: { kind: 'NEW_DEVICE' } })).toBe(0)
    await onSignIn({ ip: HOME, userAgent: ua, email: null, ok: true, userId: sup.userId, role: 'SUPERADMIN', sessionToken: 'b', deviceToken: null })
    expect(await prisma.notificationLog.count({ where: { kind: 'NEW_DEVICE' } })).toBe(1)
  })
})

describe('자동 차단 — IP 만 막는다 (03-flows 3)', () => {
  it('같은 IP 의 로그인 요청이 1초에 3번째가 되면 버스트다 — "3회 이상" (R-9)', () => {
    expect(BURST_LIMIT).toBe(3)
    const t = 1_000_000
    expect(isBurst(noteSignInAttempt(HOME, t))).toBe(false)
    expect(isBurst(noteSignInAttempt(HOME, t + 10))).toBe(false)
    expect(isBurst(noteSignInAttempt(HOME, t + 20))).toBe(true)
    // 다른 IP 는 따로 센다
    expect(noteSignInAttempt(AWAY, t + 20)).toBe(1)
    // 1초가 지나면 다시 센다
    expect(noteSignInAttempt(HOME, t + 2000)).toBe(1)
  })

  it('허용 목록 IP 는 IP 제한이 꺼져 있어도 허용 목록으로 본다 — 버스트 차단에서 뺀다 (R-9)', async () => {
    await createIpAllow(sup, { cidr: '203.0.113.0/24', note: '사무실' }, HOME)
    invalidateGuard()
    expect((await loadGuard()).enabled).toBe(false)
    expect(await isAllowlisted(HOME)).toBe(true)
    expect(await isAllowlisted(AWAY)).toBe(false)
    expect(await isAllowlisted(null)).toBe(false)
  })

  it('막으면 차단 행과 시스템 운영자 알림이 생기고, 같은 IP 에 두 번 걸리지 않는다', async () => {
    const id = await createAutoBlock(AWAY, 6, null)
    expect(id).toBeTruthy()
    expect(await createAutoBlock(AWAY, 7, null)).toBeNull()
    expect(await prisma.block.count()).toBe(1)
    expect(await prisma.notificationLog.count({ where: { kind: 'IP_BLOCKED' } })).toBe(1)
    // 해제하는 곳은 관리자 설정 › 접속 보안이다 — 알림이 그 탭으로 간다(리뷰 R-66 라, screens 로그인 이력)
    const note = await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'IP_BLOCKED' } })
    expect(note.body).toBe(`${AWAY} 에서 1초에 로그인 시도 6회가 왔습니다. 저절로 풀리지 않습니다. 관리자 설정 › 접속 보안에서 해제하거나 영구 차단으로 전환하십시오.`)
    expect(note.body).not.toContain('로그인 이력')
    expect(await isBlockedIp(AWAY)).toBe(true)
    expect(await isBlockedIp(HOME)).toBe(false)
  })

  it('계정은 막지 않는다 — 겨눈 계정은 적어 두기만 한다', async () => {
    await prisma.user.create({ data: { id: 'u-target', email: 'boss@example.com', name: '대표', emailVerified: false } })
    await createAutoBlock(AWAY, 6, 'BOSS@example.com')
    const b = await prisma.block.findFirstOrThrow()
    expect(b.userId).toBe('u-target')
    // 같은 계정이 다른 IP 에서 로그인하면 들어온다
    const v = await onSignIn({ ip: HOME, userAgent: null, email: 'boss@example.com', ok: true, userId: 'u-target', role: 'USER', sessionToken: 'x', deviceToken: null })
    expect(v.deny).toBe(false)
    await prisma.loginLog.deleteMany()
    await prisma.deviceCookie.deleteMany()
    await prisma.user.delete({ where: { id: 'u-target' } })
  })

  it('해제하면 수행자·시각이 남고 다시 들어온다', async () => {
    await createAutoBlock(AWAY, 6, null)
    const [b] = (await listBlocks(sup)).active
    await releaseBlock(sup, b!.id, { version: b!.version })
    const row = await prisma.block.findFirstOrThrow()
    expect(row.releasedBy).toBe(sup.userId)
    expect(row.releasedAt).not.toBeNull()
    expect(await logs('BLOCK_RELEASE')).toHaveLength(1)
    invalidateBlocks()
    expect(await isBlockedIp(AWAY)).toBe(false)
    await expect(releaseBlock(sup, b!.id, { version: row.version })).rejects.toThrow(Conflict)
    expect((await listBlocks(sup)).released).toHaveLength(1)
  })

  it('영구로 올려도 해제할 수 있다 — 잘못 올린 것을 되돌릴 길', async () => {
    await createAutoBlock(AWAY, 6, null)
    const [b] = (await listBlocks(sup)).active
    await escalateBlock(sup, b!.id, { version: b!.version })
    const [p] = (await listBlocks(sup)).active
    expect(p!.permanent).toBe(true)
    expect(await logs('BLOCK_PERMANENT')).toHaveLength(1)
    await releaseBlock(sup, p!.id, { version: p!.version })
    expect((await listBlocks(sup)).active).toHaveLength(0)
  })

  it('관리자는 해제하지 못한다 — 404', async () => {
    const id = (await createAutoBlock(AWAY, 6, null))!
    await expect(releaseBlock(admin, id, { version: 0 })).rejects.toThrow(NotFound)
  })
})

describe('SSH 복구 스크립트 (03-flows 2·3)', () => {
  it('IP 제한을 끄고 system 으로 남긴다. 목록은 그대로 둔다', async () => {
    await turnOn()
    expect(await disableIpGuardFromShell()).toEqual({ wasEnabled: true })
    expect((await prisma.ipSetting.findUniqueOrThrow({ where: { id: 1 } })).enabled).toBe(false)
    expect(await prisma.ipAllowlist.count()).toBe(1)
    const sys = (await logs('IP_GUARD_UPDATE')).filter((l) => l.source === 'system')
    expect(sys).toHaveLength(1)
    expect(await disableIpGuardFromShell()).toEqual({ wasEnabled: false })
  })

  it('살아 있는 차단을 IP 로 푼다', async () => {
    await createAutoBlock(AWAY, 6, null)
    expect(await releaseBlockFromShell(AWAY)).toEqual({ released: true })
    expect(await releaseBlockFromShell(AWAY)).toEqual({ released: false })
    expect((await logs('BLOCK_RELEASE')).every((l) => l.source === 'system')).toBe(true)
  })
})

describe('설정 권유 (03-flows 2, 03-decisions ⑩ S-14)', () => {
  it('꺼져 있으면 제한을 맡는 사람에게만 권하고, "표시하지 않기" 는 그 사람에게만 · 스위치로 다시 켠다', async () => {
    const sup2: Ctx = asSuper('u-super-2')
    expect(await shouldSuggestIpGuard(sup)).toBe(true)
    expect(await shouldSuggestIpGuard(admin)).toBe(false)
    // "표시하지 않기" — 화면 안내 열쇠를 넣는다. 모두가 함께 쓰는 칸(ip_setting)을 고치지 않는다
    await dismissGuide(sup, { key: IP_GUIDE })
    expect(await shouldSuggestIpGuard(sup)).toBe(false)
    expect(await shouldSuggestIpGuard(sup2)).toBe(true)
    expect(await prisma.changeLog.count({ where: { entity: 'ip_setting' } })).toBe(0)
    // 기간이 지나도 저절로 다시 뜨지 않는다(예전 30일) — 일반 설정 › 화면 안내의 스위치로 켠다
    await restoreGuide(sup, { key: IP_GUIDE })
    expect(await shouldSuggestIpGuard(sup)).toBe(true)
  })

  it('켜져 있으면 권하지 않는다', async () => {
    await turnOn()
    expect(await shouldSuggestIpGuard(sup)).toBe(false)
  })
})

describe('허용 IP 삭제 확인 — IP 제한이 켜져 있을 때만(confirm-0101, 03-decisions 13-431 · 리뷰 R-389)', () => {
  it('켜져 있으면 확인 표시 없이는 409 와 영향 줄, 주소는 그대로 — 확인하면 삭제하고 이력', async () => {
    await turnOn()
    const { id } = await createIpAllow(sup, { cidr: '10.0.0.0/8', note: '지사' }, HOME)
    const err = await deleteIpAllow(sup, id, HOME).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(NeedsConfirm)
    expect((err as NeedsConfirm).lines).toEqual(['IP 제한 대상은 이 주소에서 접속할 수 없습니다.'])
    expect(await prisma.ipAllowlist.count({ where: { id } })).toBe(1)
    expect(await logs('IP_ALLOW_REMOVE')).toHaveLength(0)

    await deleteIpAllow(sup, id, HOME, { confirmed: true })
    expect(await prisma.ipAllowlist.count({ where: { id } })).toBe(0)
    expect(await logs('IP_ALLOW_REMOVE')).toHaveLength(1)
  })

  it('꺼져 있으면 확인 없이 삭제한다', async () => {
    const { id } = await createIpAllow(sup, { cidr: '10.0.0.0/8' }, HOME)
    await deleteIpAllow(sup, id, HOME)
    expect(await prisma.ipAllowlist.count({ where: { id } })).toBe(0)
  })
})
