// 동시 로그인 한 사람 한 세션 · 멀티 디바이스(03-flows 1 "동시 로그인 · 멀티 디바이스", 03-decisions 13-348 · 리뷰 R-292).
// lib/auth.ts 의 훅 · 패스키 플러그인의 검증 갈고리 · api 가 부른다. Better Auth 를 모르게 두고 값만 받는다.
// 세션 표는 Better Auth 의 것이라 줄을 지우기만 한다. 끝낸 사실은 login_log 에 `ENDED` 줄로 남긴다(그 표는 INSERT 만 — 13-268).

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { roleCtx, type Ctx } from '@/core/domain/auth/ctx'
import { canManagePermissions, canReadIpGuard, canSetPasswordLength, isSuperadmin } from '@/core/domain/auth/policy'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { CODE_TTL_MS, isCodeShape, normalizeCode, type EndReason } from '@/core/domain/access/multi-device'
import { writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { loginWordOf } from '@/core/app/account/lock'
import { linkedUsersByPerson } from './perms'
import { deviceKeyIdOf, newDeviceCode, readStepToken, sha256Hex, verifyDeviceSignature } from './device-key'
import { common } from '@/core/locales/ko'
import { lockedUserIds } from '@/core/app/account/locked'

type Tx = Prisma.TransactionClient
const W = common.multiDevice
/** 변경 사유 최대 길이 — 다른 설정 변경 사유와 같다 */
const REASON_MAX = 200
/** 끝낸 줄의 IP 칸 — 끝낸 요청의 IP 를 모르면(서버 명령 · 해제) 이 값. 칸이 비어 있을 수 없다 */
const UNKNOWN_IP = 'unknown'

// ── 설정 ─────────────────────────────────────────

/** 지금 멀티 디바이스가 켜져 있는지 — **권한 판정 없이** 읽는 창구(로그인 훅 · proxy). 행이 없으면 꺼짐 */
export async function multiDeviceOn(): Promise<boolean> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { multiDevice: true } })
  return row?.multiDevice ?? false
}

export type MultiDeviceSummaryDto = {
  on: boolean
  /** 로그인을 막지 않은 계정 가운데 해제되지 않은 등록 기기가 없는 계정 수 — 켤 때 확인 창 */
  usersWithoutDevice: number
  /** 해제되지 않은 등록 기기 수 — 끌 때 확인 창 */
  activeDevices: number
  /** 보는 사람 본인의 해제되지 않은 기기 id — 화면이 이 브라우저의 키와 맞대 "이 기기" 를 가린다 */
  myDeviceIds: string[]
}

/** 접속 보안 탭의 멀티 디바이스 줄 — 접속 보안 조회 권한. 아니면 404 */
export async function multiDeviceSummary(ctx: Ctx): Promise<MultiDeviceSummaryDto> {
  if (!canReadIpGuard(ctx)) throw new NotFound()
  const [on, locked, withDevice, activeDevices, users, mine] = await Promise.all([
    multiDeviceOn(),
    lockedUserIds(prisma),
    prisma.deviceKey.findMany({ where: { revokedAt: null }, distinct: ['userId'], select: { userId: true } }),
    prisma.deviceKey.count({ where: { revokedAt: null } }),
    prisma.user.findMany({ select: { id: true } }),
    prisma.deviceKey.findMany({ where: { userId: ctx.userId, revokedAt: null }, select: { id: true } }),
  ])
  const skip = new Set([...locked, ...withDevice.map((d) => d.userId)])
  return {
    on, activeDevices,
    usersWithoutDevice: users.filter((u) => !skip.has(u.id)).length,
    myDeviceIds: mine.map((m) => m.id),
  }
}

/**
 * 멀티 디바이스를 켜고 끈다(13-348 ②). 접속 보안 수정 권한이 없으면 404, 사유 없음 · 너무 김은 400.
 * **켤 때는 이 브라우저의 기기 등록 키(`deviceKeyId`)가 켜는 사람의 해제되지 않은 기기여야 한다** — 켠 사람이 다음 로그인에 잠기지 않게.
 * 같은 값이면 아무것도 남기지 않는다. 이미 있는 세션은 끝내지 않는다(다음 로그인부터, 03-flows 1).
 */
export async function updateMultiDevice(
  ctx: Ctx,
  input: { on: boolean; reason: string; deviceKeyId?: string | null },
): Promise<{ changed: number }> {
  if (!canSetPasswordLength(ctx)) throw new NotFound()
  const reason = input.reason.trim()
  if (!reason) throw new Invalid(W.reasonMissing)
  if (reason.length > REASON_MAX) throw new Invalid(W.reasonTooLong(REASON_MAX))
  if (input.on) {
    const mine = input.deviceKeyId
      ? await prisma.deviceKey.findFirst({ where: { id: input.deviceKeyId, userId: ctx.userId, revokedAt: null }, select: { id: true } })
      : null
    if (!mine) throw new Conflict(W.registerFirst)
  }
  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { multiDevice: true } })
    if (before.multiDevice === input.on) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { multiDevice: input.on } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: 'multiDevice', type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
      before: { multiDevice: before.multiDevice }, after: { multiDevice: input.on, reason },
    })
    return { changed: 1 }
  })
}

/** 서버 명령 `npm run multi-device:off` — 모두 잠겼을 때(05-operations). 행위자는 시스템, 사유를 남긴다 */
export async function turnOffMultiDeviceBySystem(reason: string): Promise<{ changed: number }> {
  const why = reason.trim().slice(0, REASON_MAX)
  if (!why) throw new Invalid(W.reasonMissing)
  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { multiDevice: true } })
    if (!before.multiDevice) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { multiDevice: false } })
    await writeSystemChangeLog(tx, {
      entity: 'app_setting', entityId: 'multiDevice', type: 'SETTING_UPDATE', label: W.labelBySystem, action: 'UPDATE',
      before: { multiDevice: true }, after: { multiDevice: false, reason: why },
    })
    return { changed: 1 }
  })
}

// ── 세션 끝내기 ───────────────────────────────────

/** 세션 줄들을 지우고 끝낸 세션마다 로그인 이력 `ENDED` 줄을 남긴다. 지운 수를 돌려준다 */
async function endSessionsTx(tx: Tx, userId: string, rows: { token: string }[], reason: EndReason, ip: string | null): Promise<number> {
  if (rows.length === 0) return 0
  const tokens = rows.map((r) => r.token)
  const { count } = await tx.session.deleteMany({ where: { token: { in: tokens }, userId } })
  await tx.loginLog.createMany({
    data: tokens.map((t) => ({ ip: ip ?? UNKNOWN_IP, userId, sessionHash: sha256Hex(t), result: 'ENDED' as const, failReason: reason })),
  })
  return count
}

/** 그 등록 기기로 만든 세션들 — 성공 로그인 줄의 `deviceKeyId` 와 세션 해시로 맞춘다 */
async function sessionsOfDeviceTx(tx: Tx, userId: string, keyId: string): Promise<{ token: string }[]> {
  const [sessions, logins] = await Promise.all([
    tx.session.findMany({ where: { userId }, select: { token: true } }),
    tx.loginLog.findMany({ where: { userId, deviceKeyId: keyId, result: 'SUCCESS' }, select: { sessionHash: true } }),
  ])
  const hashes = new Set(logins.map((l) => l.sessionHash))
  return sessions.filter((s) => hashes.has(sha256Hex(s.token)))
}

/**
 * 새 로그인의 뒤처리 — 그 사람의 다른 세션을 끝낸다(13-348 ①). 기기 등록 키로 들어왔으면(멀티 디바이스) **같은 기기의 이전 세션만**,
 * 아니면 모든 다른 세션. 같은 브라우저의 창 · 탭은 같은 세션 쿠키라 여기에 걸리지 않는다. 실패해도 로그인은 그대로 둔다(로그만).
 */
export async function endOtherSessions(input: { userId: string; keepToken: string; deviceKeyId?: string | null; ip: string | null }): Promise<number> {
  try {
    return await prisma.$transaction(async (tx) => {
      const rows = input.deviceKeyId
        ? await sessionsOfDeviceTx(tx, input.userId, input.deviceKeyId)
        : await tx.session.findMany({ where: { userId: input.userId }, select: { token: true } })
      return endSessionsTx(tx, input.userId, rows.filter((r) => r.token !== input.keepToken), 'SIGNED_IN_ELSEWHERE', input.ip)
    })
  } catch (e) {
    log.warn({ userId: input.userId, err: e instanceof Error ? e.name : 'unknown' }, '다른 세션 끝내기 실패')
    return 0
  }
}

/** 로그인을 막을 때(퇴사 · 계정 삭제) — 그 계정의 세션을 모두 끝내고 등록 기기를 모두 해제한다(13-348 ⑥). 같은 트랜잭션 */
export async function endAllForLockTx(tx: Tx, ctx: Ctx, userId: string): Promise<{ sessionsEnded: number; devicesRevoked: number }> {
  const rows = await tx.session.findMany({ where: { userId }, select: { token: true } })
  const sessionsEnded = await endSessionsTx(tx, userId, rows, 'ACCOUNT_LOCKED', null)
  const keys = await tx.deviceKey.findMany({ where: { userId, revokedAt: null }, select: { id: true, label: true, passkeyId: true } })
  for (const k of keys) await revokeKeyTx(tx, ctx, userId, k, null)
  return { sessionsEnded, devicesRevoked: keys.length }
}

/** 끝난 세션 쿠키의 이유 — proxy 가 세션이 없을 때만 묻는다. 없으면 null */
export async function endedOfToken(token: string): Promise<{ reason: string | null; at: Date } | null> {
  const row = await prisma.loginLog.findFirst({
    where: { sessionHash: sha256Hex(token), result: 'ENDED' },
    orderBy: { at: 'desc' }, select: { failReason: true, at: true },
  })
  return row ? { reason: row.failReason, at: row.at } : null
}

// ── 로그인 확인 ───────────────────────────────────

/** 비밀번호 단계를 지난 계정의 해제되지 않은 기기 id — 화면이 이 브라우저의 키와 맞대 본다(03-flows 1 순서 2) */
export async function activeDeviceIdsOf(userId: string): Promise<string[]> {
  const rows = await prisma.deviceKey.findMany({ where: { userId, revokedAt: null }, select: { id: true } })
  return rows.map((r) => r.id)
}

/**
 * 패스키 서명이 맞은 뒤, 세션을 만들기 **전에** 보는 것(03-flows 1 순서 3). 하나라도 틀리면 거절 — 이유는 밝히지 않는다.
 * 패스키 · 기기 등록 키가 모두 비밀번호 단계의 계정 것이어야 하고, 기기는 해제되지 않았고, 기기 서명이 이 의식의 일회용 값에 맞아야 한다.
 */
export async function checkDeviceLogin(input: {
  stepUserId: string; credentialId: string; keyId: string; signature: string; challenge: string
}): Promise<boolean> {
  const [pk, key] = await Promise.all([
    prisma.passkey.findFirst({ where: { credentialID: input.credentialId }, select: { userId: true } }),
    prisma.deviceKey.findUnique({ where: { id: input.keyId }, select: { userId: true, publicKey: true, revokedAt: true } }),
  ])
  if (!pk || pk.userId !== input.stepUserId) return false
  if (!key || key.userId !== input.stepUserId || key.revokedAt) return false
  return verifyDeviceSignature(key.publicKey, input.challenge, input.signature)
}

/** 로그인에 쓴 기기의 마지막 사용 — 실패해도 로그인은 그대로 */
export async function touchDevice(keyId: string): Promise<void> {
  await prisma.deviceKey.update({ where: { id: keyId }, data: { lastUsedAt: new Date() } }).catch(() => undefined)
}

// ── 등록 ─────────────────────────────────────────

/** 코드가 그 계정에 쓸 수 있는지(지나지 않음 · 쓰지 않음) — 패스키 창을 띄우기 전에 먼저 본다. 쓰지는 않는다 */
export async function isUsableCode(userId: string, raw: string | null, now = new Date()): Promise<boolean> {
  const code = normalizeCode(raw ?? '')
  if (!isCodeShape(code)) return false
  const row = await prisma.deviceCode.findUnique({ where: { codeHash: sha256Hex(code) }, select: { userId: true, usedAt: true, expiresAt: true } })
  return !!row && row.userId === userId && !row.usedAt && row.expiresAt > now
}

/**
 * 기기를 등록한다(13-348 ④) — 패스키 등록 검증이 맞은 뒤, 패스키를 저장하기 전에 플러그인 갈고리가 부른다. 한 트랜잭션에
 * 코드 쓰기(`usedAt`) · `device_key` 만들기 · 변경 이력. `code` 가 null 이면 **이 기기 등록**(코드를 발급할 수 있는 사람이 자기 기기를,
 * 디자인 합의 2026-12-23) — 쓴 코드 한 줄을 남겨 둔다. 기기 서명이 이 의식의 일회용 값에 맞지 않으면 거절한다.
 */
export async function registerDevice(input: {
  userId: string; role: unknown; code: string | null
  jwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string }; signature: string; challenge: string; label: string
}, now = new Date()): Promise<{ ok: true; keyId: string } | { ok: false }> {
  const publicKey = JSON.stringify(input.jwk)
  if (!verifyDeviceSignature(publicKey, input.challenge, input.signature)) return { ok: false }
  const keyId = deviceKeyIdOf(input.jwk)
  const ctx = roleCtx(input.userId, input.role)
  return prisma.$transaction(async (tx) => {
    if (input.code !== null) {
      const code = normalizeCode(input.code)
      if (!isCodeShape(code)) return { ok: false } as const
      const used = await tx.deviceCode.updateMany({
        where: { codeHash: sha256Hex(code), userId: input.userId, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      })
      if (used.count !== 1) return { ok: false } as const
    } else {
      if (!isSuperadmin(ctx)) return { ok: false } as const
      await tx.deviceCode.create({
        data: { userId: input.userId, codeHash: sha256Hex(`self:${keyId}:${now.getTime()}`), expiresAt: now, usedAt: now, createdBy: input.userId },
      })
    }
    if (await tx.deviceKey.findUnique({ where: { id: keyId }, select: { id: true } })) return { ok: false } as const
    await tx.deviceKey.create({ data: { id: keyId, userId: input.userId, publicKey, label: input.label } })
    await writeChangeLog(tx, ctx, {
      entity: 'device_key', entityId: keyId, type: 'DEVICE_REGISTER', label: W.registered(input.label), action: 'CREATE',
      before: null, after: { label: input.label, userId: input.userId },
    })
    return { ok: true, keyId } as const
  })
}

/** 등록이 끝난 뒤 그 등록의 패스키를 기기에 잇는다 — 해제 때 함께 지울 패스키를 안다 */
export async function linkPasskey(keyId: string, passkeyId: string): Promise<void> {
  await prisma.deviceKey.updateMany({ where: { id: keyId, passkeyId: null }, data: { passkeyId } })
}

/**
 * 기기 등록 코드를 발급한다(13-348 ④) — 최고 관리자만, 아니면 404. 그 계정의 쓰지 않은 앞 코드는 만료시킨다.
 * **원문은 돌려주기만 하고 저장 · 로그 · 이력에 남기지 않는다**(절대 규칙 9).
 */
export async function issueDeviceCode(ctx: Ctx, userId: string, now = new Date()): Promise<{ code: string; expiresAt: string }> {
  if (!canManagePermissions(ctx)) throw new NotFound()
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) throw new NotFound()
  if (await prisma.loginLock.findUnique({ where: { userId }, select: { userId: true } })) throw new Conflict(W.lockedAccount)
  const code = newDeviceCode()
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS)
  await prisma.$transaction(async (tx) => {
    await tx.deviceCode.updateMany({ where: { userId, usedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } })
    const row = await tx.deviceCode.create({ data: { userId, codeHash: sha256Hex(code), expiresAt, createdBy: ctx.userId }, select: { id: true } })
    await writeChangeLog(tx, ctx, {
      entity: 'device_code', entityId: row.id, type: 'DEVICE_CODE_ISSUE', label: W.codeIssued(await loginWordOf(tx, userId)), action: 'CREATE',
      before: null, after: { userId, expiresAt },
    })
  })
  return { code, expiresAt: expiresAt.toISOString() }
}

// ── 등록 기기 보기 · 해제 ─────────────────────────

export type DeviceDto = {
  id: string
  label: string
  /** 동기화되는 패스키(iCloud · Google) — 회색 "동기화" 태그 */
  synced: boolean
  createdAt: string
  lastUsedAt: string | null
}

/** 그 계정의 해제되지 않은 등록 기기 — 본인 또는 최고 관리자. 아니면 404 */
export async function listDevicesOf(ctx: Ctx, userId: string): Promise<DeviceDto[]> {
  if (userId !== ctx.userId && !canManagePermissions(ctx)) throw new NotFound()
  const keys = await prisma.deviceKey.findMany({
    where: { userId, revokedAt: null }, orderBy: { createdAt: 'asc' },
    select: { id: true, label: true, passkeyId: true, createdAt: true, lastUsedAt: true },
  })
  const pkIds = keys.map((k) => k.passkeyId).filter((v): v is string => !!v)
  const pks = pkIds.length ? await prisma.passkey.findMany({ where: { id: { in: pkIds } }, select: { id: true, backedUp: true } }) : []
  const synced = new Map(pks.map((p) => [p.id, p.backedUp]))
  return keys.map((k) => ({
    id: k.id, label: k.label, synced: !!(k.passkeyId && synced.get(k.passkeyId)),
    createdAt: k.createdAt.toISOString(), lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
  }))
}

/** 기기 하나를 해제하는 트랜잭션 몸통 — 해제 시각 · 그 기기의 세션 끝내기 · 쓰는 곳이 없는 패스키 지우기 · 이력 */
async function revokeKeyTx(
  tx: Tx, ctx: Ctx, userId: string, key: { id: string; label: string; passkeyId: string | null }, ip: string | null,
): Promise<number> {
  await tx.deviceKey.update({ where: { id: key.id }, data: { revokedAt: new Date(), revokedBy: ctx.userId } })
  const ended = await endSessionsTx(tx, userId, await sessionsOfDeviceTx(tx, userId, key.id), 'DEVICE_REVOKED', ip)
  if (key.passkeyId) {
    const others = await tx.deviceKey.count({ where: { passkeyId: key.passkeyId, revokedAt: null } })
    if (others === 0) await tx.passkey.deleteMany({ where: { id: key.passkeyId } })
  }
  await writeChangeLog(tx, ctx, {
    entity: 'device_key', entityId: key.id, type: 'DEVICE_REVOKE', label: W.revoked(key.label), action: 'UPDATE',
    before: { revokedAt: null }, after: { revokedAt: new Date(), sessionsEnded: ended },
  })
  return ended
}

/** 등록 기기를 해제한다(13-348 ⑤) — 본인 기기는 본인, 다른 사람 기기는 최고 관리자. 아니면 404. 이미 해제했으면 404 */
export async function revokeDevice(ctx: Ctx, keyId: string, ip: string | null): Promise<{ sessionsEnded: number }> {
  const key = await prisma.deviceKey.findUnique({ where: { id: keyId }, select: { id: true, userId: true, label: true, passkeyId: true, revokedAt: true } })
  if (!key || key.revokedAt) throw new NotFound()
  if (key.userId !== ctx.userId && !canManagePermissions(ctx)) throw new NotFound()
  const sessionsEnded = await prisma.$transaction((tx) => revokeKeyTx(tx, ctx, key.userId, key, ip))
  return { sessionsEnded }
}

// ── 기기 확인 상태(세션 없는 화면) ─────────────────

export type DeviceStepDto = {
  /** 비밀번호 단계를 지난 계정의 해제되지 않은 기기 id — 화면이 이 브라우저의 키와 맞대 본다 */
  deviceIds: string[]
  /** 쿠키가 끝나는 시각 — 화면이 넘기면 로그인 화면으로 돌아간다 */
  expiresAt: string
}

/** 쿠키 `ledger_step` 로 연 기기 확인 상태 — 쿠키가 없거나 지났거나 멀티 디바이스가 꺼져 있으면 null(api 는 404) */
export async function deviceStepState(stepToken: string | null | undefined): Promise<DeviceStepDto | null> {
  const step = readStepToken(stepToken)
  if (!step || !(await multiDeviceOn())) return null
  return { deviceIds: await activeDeviceIdsOf(step.userId), expiresAt: new Date(step.exp).toISOString() }
}

/**
 * 임직원 상세 ⋯ "등록 기기" 링크의 대상 계정(screens "사용자별 권한", 13-348 ⑤) — 최고 관리자 · 멀티 디바이스 켜짐 · 그 사람의 로그인 계정이
 * 하나일 때만 그 계정 id. 아니면 null(링크를 그리지 않는다)
 */
export async function deviceAdminUserOf(ctx: Ctx, personId: string): Promise<string | null> {
  if (!canManagePermissions(ctx) || !(await multiDeviceOn())) return null
  const users = (await linkedUsersByPerson(prisma, [personId])).get(personId) ?? []
  return users.length === 1 ? users[0]! : null
}
