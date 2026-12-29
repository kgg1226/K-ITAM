// 이상 행위 알림 셋(03-decisions 13-311 · 03-flows 17 "이상 행위 알림 셋", 리뷰 R-263) — DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 권한 상승 · 마스킹 해제 내보내기 · 분산 대입 의심을 그 자리에서 최고 관리자 전원에게, 메신저 발송 목록과 관계없이 메신저로도 알린다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { NO_PERMS, type Ctx } from '@/core/domain/auth/ctx'
import { Invalid } from '@/core/domain/errors'
import { saveGroup, saveUserPermissions } from '@/core/app/access/admin'
import { onSignIn } from '@/core/app/access/sign-in'
import { checkLoginSpray } from '@/core/app/notify/anomaly'
import { saveNotifySettings } from '@/core/app/notify/settings'
import { listReceiverRows } from '@/core/app/notify/inbox'
import { listMyNotifications, setNotificationMute } from '@/core/app/settings/prefs'
import { createInstantExport } from '@/modules/evidence/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { giveGroup } from '@/tests/db/perm'

const tag = `anom-${Date.now().toString(36)}`
const id = (n: string) => `${tag}-${n}`
const SU = id('su')
const A = id('a')
const su: Ctx = asSuper(SU)
const admin: Ctx = asCtx(id('ad'), OLD_ADMIN)

async function user(userId: string, role: 'USER' | 'SUPERADMIN' = 'USER', name = userId) {
  await prisma.user.upsert({
    where: { id: userId },
    create: { id: userId, name, email: `${userId}@example.com`, role },
    update: { role, personId: null },
  })
}

const logs = (kind: string) =>
  prisma.notificationLog.findMany({ where: { kind }, orderBy: { createdAt: 'asc' }, select: { id: true, title: true, body: true, href: true, channel: true, dedupeKey: true } })
const superadmins = async () => (await prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } })).map((u) => u.id).sort()
const inboxOf = async (notificationId: string) =>
  (await prisma.notificationInbox.findMany({ where: { notificationId }, select: { userId: true } })).map((r) => r.userId).sort()

async function dropMine() {
  const mine = { startsWith: tag }
  await prisma.session.deleteMany({ where: { userId: mine } })
  await prisma.user.deleteMany({ where: { id: mine } })
}

beforeEach(async () => {
  await cleanDb()
  await dropMine()
  await user(SU, 'SUPERADMIN', '가상 최고')
  await user(A, 'USER', '가상 직원')
  await user(admin.userId, 'USER', '가상 관리')
})
afterEach(() => {
  vi.unstubAllEnvs()
})
afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

describe('권한 상승(PRIVILEGE_RAISED)', () => {
  it('최고 관리자 지정은 최고 관리자 전원의 알림함에 한 건 — 누르면 권한 변경 기록', async () => {
    const p = await prisma.person.create({ data: { email: `${A}@example.com`, name: '가상 직원', status: 'ACTIVE' }, select: { id: true } })
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: {}, ipRestricted: false, superadmin: true, reason: '운영 이관' })
    const [n, ...rest] = await logs('PRIVILEGE_RAISED')
    expect(rest).toEqual([])
    expect(n!.title).toBe('가상 직원 → 최고 관리자 · 수행 가상 최고')
    expect(n!.href).toBe('/admin/log')
    expect(n!.body).toContain('사유: 운영 이관')
    // 받는 계정 설정과 관계없이 최고 관리자 전원 — 지정된 A 도 이제 최고 관리자다
    expect(await inboxOf(n!.id)).toEqual(await superadmins())
    expect(await inboxOf(n!.id)).toContain(A)
    expect(p.id).toBeTruthy()
  })

  it('개별 추가로 한 항목의 단계가 오르면 알린다 — 그 항목 · 단계를 적는다', async () => {
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: { export: 2 }, ipRestricted: false, superadmin: false, reason: '감사 대응' })
    const [n] = await logs('PRIVILEGE_RAISED')
    expect(n!.title).toMatch(/^가상 직원 → .+ 수정 · 수행 가상 최고$/)
  })

  it('낮추기 · IP 제한만 바꾸기는 알리지 않는다', async () => {
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: { export: 2 }, ipRestricted: false, superadmin: false, reason: '올림' })
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: { export: 1 }, ipRestricted: false, superadmin: false, reason: '내림' })
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: { export: 1 }, ipRestricted: true, superadmin: false, reason: 'IP 제한' })
    expect(await logs('PRIVILEGE_RAISED')).toHaveLength(1)
  })

  it('그룹 권한을 올리거나 인원을 넣으면 오른 계정을 함께 적는다 — 저장 한 번에 한 건', async () => {
    const B = id('b')
    await user(B, 'USER', '가상 둘째')
    const gid = await giveGroup([A], { ...NO_PERMS, asset: 1 }, `${tag} 그룹`)
    const g = await prisma.permGroup.findUniqueOrThrow({ where: { id: gid }, select: { version: true, name: true } })
    await saveGroup(su, { id: gid, version: g.version, name: g.name, levels: { asset: 2 }, memberIds: [A, B], reason: '실사 지원' })
    const [n, ...rest] = await logs('PRIVILEGE_RAISED')
    expect(rest).toEqual([])
    expect(n!.title).toMatch(/^가상 (직원|둘째) 외 1명 → 자산 수정 · 수행 가상 최고$/)
    expect(n!.body).toContain('가상 직원 → 자산 수정')
    expect(n!.body).toContain('가상 둘째 → 자산 수정')
  })

  it('그룹 권한을 내리면 알리지 않는다', async () => {
    const gid = await giveGroup([A], { ...NO_PERMS, asset: 2 }, `${tag} 내림`)
    const g = await prisma.permGroup.findUniqueOrThrow({ where: { id: gid }, select: { version: true, name: true } })
    await saveGroup(su, { id: gid, version: g.version, name: g.name, levels: { asset: 1 }, memberIds: [A], reason: '축소' })
    expect(await logs('PRIVILEGE_RAISED')).toEqual([])
  })
})

describe('마스킹 해제 내보내기(UNMASKED_EXPORT)', () => {
  it('가림을 끈 즉시 내보내기는 알린다 — 누르면 그 변경 이력 줄', async () => {
    await createInstantExport(admin, { targets: ['accounts'], mask: false, reason: 'AUDIT' })
    const [n, ...rest] = await logs('UNMASKED_EXPORT')
    expect(rest).toEqual([])
    const row = await prisma.changeLog.findFirstOrThrow({ where: { type: 'EXPORT_GENERATED' }, select: { id: true } })
    expect(n!.href).toBe(`/settings/changes?detail=${row.id}`)
    expect(n!.title).toMatch(/ · \d+행 · 수행 가상 관리$/)
    expect(await inboxOf(n!.id)).toEqual(await superadmins())
  })

  it('가림을 켠 내보내기는 알리지 않는다', async () => {
    await createInstantExport(admin, { targets: ['accounts'], mask: true })
    expect(await logs('UNMASKED_EXPORT')).toEqual([])
  })
})

describe('분산 대입 의심(LOGIN_SPRAY)', () => {
  const fail = (ip: string, email: string) => onSignIn({ ip, userAgent: 'test', email, ok: false, reason: 'INVALID_EMAIL_OR_PASSWORD' })
  const target = () => `${tag}-target@example.com`

  it('한 아이디에 서로 다른 IP 5곳 · 실패 10회면 한 건 — 아이디는 앞 두 글자만, 같은 시간에 다시 알리지 않는다', async () => {
    for (let i = 0; i < 10; i++) await fail(`198.51.100.${200 + (i % 5)}`, i % 2 ? target().toUpperCase() : target())
    const [n, ...rest] = await logs('LOGIN_SPRAY')
    expect(rest).toEqual([])
    expect(n!.title).toBe('계정 an*** · IP 5곳 · 실패 10회')
    expect(n!.href).toBe('/settings/login-log?result=FAIL')
    // 아이디 원문은 제목 · 본문 · 열쇠 어디에도 없다
    for (const v of [n!.title, n!.body, n!.dedupeKey!]) expect(v.toLowerCase()).not.toContain(tag)
    await fail('198.51.100.210', target())
    expect(await logs('LOGIN_SPRAY')).toHaveLength(1)
    expect(await inboxOf(n!.id)).toEqual(await superadmins())
  })

  it('IP 가 4곳뿐이면 실패가 많아도 알리지 않는다 — 계정도 막지 않는다', async () => {
    for (let i = 0; i < 12; i++) await fail(`198.51.100.${220 + (i % 4)}`, target())
    expect(await logs('LOGIN_SPRAY')).toEqual([])
  })

  it('기준값은 설치처 설정값을 따른다 — 1 이하는 기본값으로 본다', async () => {
    vi.stubEnv('LOGIN_SPRAY_MIN_IPS', '3')
    vi.stubEnv('LOGIN_SPRAY_MIN_FAILS', '3')
    for (let i = 0; i < 3; i++) await fail(`198.51.100.${230 + i}`, target())
    expect(await logs('LOGIN_SPRAY')).toHaveLength(1)

    await cleanDb()
    vi.stubEnv('LOGIN_SPRAY_MIN_IPS', '1')
    vi.stubEnv('LOGIN_SPRAY_MIN_FAILS', '0')
    for (let i = 0; i < 3; i++) await fail(`198.51.100.${240 + i}`, target())
    expect(await checkLoginSpray(target())).toBe(false)
    expect(await logs('LOGIN_SPRAY')).toEqual([])
  })
})

describe('끌 수 없다 — 받을 알림 · 메신저 발송', () => {
  it('메신저 발송 목록에 없어도 메신저가 연결되어 있으면 메신저로도 간다', async () => {
    vi.stubEnv('MESSENGER_WEBHOOK_URL', 'https://hooks.slack.com/services/T000/B000/XXXXXXXX')
    await prisma.appSetting.upsert({ where: { id: 1 }, create: { notifyChannels: { slack: [] } }, update: { notifyChannels: { slack: [] } } })
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: { export: 2 }, ipRestricted: false, superadmin: false, reason: '올림' })
    const [n] = await logs('PRIVILEGE_RAISED')
    expect(n!.channel).toBe('SLACK')
  })

  it('메신저를 쓰지 않으면 알림함으로만 간다', async () => {
    vi.stubEnv('MESSENGER_WEBHOOK_URL', '')
    vi.stubEnv('SLACK_WEBHOOK_URL', '')
    await prisma.appSetting.upsert({ where: { id: 1 }, create: { messenger: 'NONE' }, update: { messenger: 'NONE' } })
    await saveUserPermissions(su, { userId: A, groupIds: [], levels: { export: 2 }, ipRestricted: false, superadmin: false, reason: '올림' })
    const [n] = await logs('PRIVILEGE_RAISED')
    expect(n!.channel).toBe('SYSTEM')
  })

  it('메신저 발송을 끄거나 켤 수 없다 — 받을 알림 줄은 끌 수 없음 · 관리자 표 스위치 잠금', async () => {
    for (const kind of ['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY']) {
      await expect(saveNotifySettings(su, { receivers: [], slack: [{ kind, slack: false }] })).rejects.toBeInstanceOf(Invalid)
      await expect(setNotificationMute(su, { kind, muted: true })).rejects.toBeInstanceOf(Invalid)
    }
    const rows = (await listMyNotifications(su)).filter((r) => ['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'].includes(r.kind))
    expect(rows.map((r) => r.kind)).toEqual(['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'])
    for (const r of rows) expect(r).toMatchObject({ canMute: false })
    // 메신저 스위치는 관리자 설정 › 알림 · 메신저 한 곳에만 있고 켠 채로 잠긴다(13-391 · 리뷰 R-333)
    const admin = (await listReceiverRows(su)).filter((r) => ['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'].includes(r.kind))
    for (const r of admin) expect(r).toMatchObject({ slack: true, slackLocked: true, fixed: true })
  })
})
