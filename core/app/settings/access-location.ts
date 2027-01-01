// 접속 위치 기록 켜기 · 끄기 · 공지문(02-data-model `app_setting.accessLocation*`, 03-flows 30, 03-decisions 13-257 · 리뷰 R-195).
// `app_setting` 은 core 의 표라 여기서만 쓴다. 켜기 · 끄기 · 공지 교체 · 도시 판정은 최고 관리자만 하고, 바꿀 때마다 `SETTING_UPDATE` 한 줄을
// 같은 트랜잭션에 남긴다. 공지문 파일은 FileStore 에 먼저 두고(저장소는 DB 트랜잭션 밖), 끝내 못 쓰면 지운다 — 네트워크 구성도 판과 같은 꼴.

import { prisma } from '@/core/infra/db'
import { fileStore } from '@/core/infra/file-store'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageAccessLocation, canReadAccessNotice } from '@/core/domain/auth/policy'
import { Invalid, NotFound } from '@/core/domain/errors'
import { cleanFileName } from '@/core/domain/text-normalize'
import {
  NOTICE_MAX_BYTES, noticeDateOk, noticeFileKind, noticeMissing, type NoticeKind, type NoticeMethod,
} from '@/core/domain/access-location'
import { dayOf, kstToday } from '@/core/domain/day'
import { common } from '@/core/locales/ko'
import { writeChangeLog } from '@/core/app/record/change-log'

const W = common.accessLocation
const ENTITY_ID = 'accessLocation'

export type AccessLocationSetting = {
  /** 켠 시각(한국 시각 문자열이 아니라 Date — 화면이 바꾼다). null 이면 꺼짐 */
  enabledAt: Date | null
  noticeDate: string | null
  noticeMethod: NoticeMethod | null
  noticeFilename: string | null
  cityCheck: boolean
}

const SELECT = {
  accessLocationEnabledAt: true, accessLocationNoticeDate: true, accessLocationNoticeMethod: true,
  accessLocationNoticeFilename: true, accessLocationNoticeFileKey: true, accessLocationCityCheck: true,
} as const

type Row = {
  accessLocationEnabledAt: Date | null; accessLocationNoticeDate: Date | null; accessLocationNoticeMethod: NoticeMethod | null
  accessLocationNoticeFilename: string | null; accessLocationNoticeFileKey: string | null; accessLocationCityCheck: boolean
}

function settingOf(r: Row | null): AccessLocationSetting {
  return {
    enabledAt: r?.accessLocationEnabledAt ?? null,
    noticeDate: r ? dayOf(r.accessLocationNoticeDate) : null,
    noticeMethod: r?.accessLocationNoticeMethod ?? null,
    noticeFilename: r?.accessLocationNoticeFilename ?? null,
    cityCheck: r?.accessLocationCityCheck ?? false,
  }
}

/** 변경 이력의 전후 — 파일은 이름과 열쇠(첨부 id)만 싣는다 */
function logOf(s: AccessLocationSetting, fileKey: string | null) {
  return {
    accessLocationOn: s.enabledAt !== null, noticeDate: s.noticeDate, noticeMethod: s.noticeMethod,
    noticeFile: s.noticeFilename, noticeFileKey: fileKey, cityCheck: s.cityCheck,
  }
}

/**
 * 켜져 있는가와 도시 판정 — **권한 판정 없이** 읽는 창구. 가져오기 · 판정 · 화면 칸을 그릴지 정하는 데만 쓴다(값에 개인정보 없음).
 */
export async function accessLocationMode(): Promise<{ on: boolean; cityCheck: boolean }> {
  const r = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { accessLocationEnabledAt: true, accessLocationCityCheck: true } })
  return { on: !!r?.accessLocationEnabledAt, cityCheck: r?.accessLocationCityCheck ?? false }
}

function requireManage(ctx: Ctx) {
  if (!canManageAccessLocation(ctx)) throw new NotFound()
}

export async function getAccessLocationSetting(ctx: Ctx): Promise<AccessLocationSetting> {
  requireManage(ctx)
  return settingOf(await prisma.appSetting.findUnique({ where: { id: 1 }, select: SELECT }))
}

/**
 * 켜기 · 공지 교체(03-flows 30 "켜기"). 공지문 파일 · 공지일 · 공지 방법이 모두 있어야 한다 — 켜져 있고 파일을 새로 고르지 않았으면 이미 올린
 * 공지문을 쓴다. 빈 칸이 있으면 400. 켜는 일 · 공지를 바꾸는 일 모두 `SETTING_UPDATE` 한 줄(첨부 열쇠 포함).
 */
export async function enableAccessLocation(
  ctx: Ctx, input: { file: { name: string; bytes: Uint8Array } | null; date: string | null; method: string | null },
  now = new Date(),
): Promise<void> {
  requireManage(ctx)
  const before = await prisma.appSetting.findUnique({ where: { id: 1 }, select: SELECT })
  const on = !!before?.accessLocationEnabledAt
  const missing = noticeMissing({
    hasFile: !!input.file && input.file.bytes.byteLength > 0, hasStoredFile: on && !!before?.accessLocationNoticeFileKey,
    date: input.date, method: input.method,
  })
  if (missing.length > 0) throw new Invalid(W.noticeMissing)
  if (!noticeDateOk(input.date!, kstToday(now))) throw new Invalid(W.noticeDateFuture)
  let kind: NoticeKind | null = null
  let filename: string | null = null
  if (input.file && input.file.bytes.byteLength > 0) {
    if (input.file.bytes.byteLength > NOTICE_MAX_BYTES) throw new Invalid(W.noticeTooBig)
    filename = cleanFileName(input.file.name, 'notice')
    kind = noticeFileKind(filename, input.file.bytes)
    if (!kind) throw new Invalid(W.noticeKind)
  }
  const fileKey = kind ? `access-notice/${crypto.randomUUID()}` : before!.accessLocationNoticeFileKey!
  if (kind) await fileStore().put(fileKey, input.file!.bytes, 'application/octet-stream')
  try {
    await prisma.$transaction(async (tx) => {
      const prev = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: SELECT })
      const data = {
        accessLocationEnabledAt: prev.accessLocationEnabledAt ?? now,
        accessLocationNoticeDate: new Date(`${input.date}T00:00:00Z`),
        accessLocationNoticeMethod: input.method as NoticeMethod,
        accessLocationNoticeFileKey: fileKey,
        accessLocationNoticeFilename: filename ?? prev.accessLocationNoticeFilename,
      }
      const after = await tx.appSetting.update({ where: { id: 1 }, data, select: SELECT })
      await writeChangeLog(tx, ctx, {
        entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
        before: logOf(settingOf(prev), prev.accessLocationNoticeFileKey), after: logOf(settingOf(after), fileKey),
      })
    })
  } catch (e) {
    if (kind) await fileStore().delete(fileKey).catch(() => {})
    throw e
  }
}

/** 끄기(03-flows 30 "끄기") — 사유 필수(200자). 받은 기록은 지우지 않는다(1년 보관 규칙대로). 공지문은 이력 증적이라 그대로 둔다 */
export async function disableAccessLocation(ctx: Ctx, reason: string): Promise<void> {
  requireManage(ctx)
  const why = reason.trim()
  if (!why) throw new Invalid(W.offReasonMissing)
  if (why.length > 200) throw new Invalid(W.offReasonTooLong)
  await prisma.$transaction(async (tx) => {
    const prev = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: SELECT })
    if (!prev.accessLocationEnabledAt) throw new Invalid(W.alreadyOff)
    const after = await tx.appSetting.update({ where: { id: 1 }, data: { accessLocationEnabledAt: null }, select: SELECT })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
      before: logOf(settingOf(prev), prev.accessLocationNoticeFileKey),
      after: { ...logOf(settingOf(after), after.accessLocationNoticeFileKey), reason: why },
    })
  })
}

/** 도시도 판정(기본 꺼짐). 같은 값이면 남기지 않는다. 이미 판정한 줄은 다시 판정하지 않는다 — 다음 가져오기부터 */
export async function setAccessLocationCityCheck(ctx: Ctx, on: boolean): Promise<{ changed: number }> {
  requireManage(ctx)
  return prisma.$transaction(async (tx) => {
    const prev = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { accessLocationCityCheck: true } })
    if (prev.accessLocationCityCheck === on) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { accessLocationCityCheck: on } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
      before: { cityCheck: prev.accessLocationCityCheck }, after: { cityCheck: on },
    })
    return { changed: 1 }
  })
}

/**
 * 공지문 내려받기 — 절대 규칙 7 의 "첨부 다운로드" 지점(07-permissions "내려받기 지점"). **정책을 먼저 묻고, 그다음에 설정 행과 파일을
 * 읽는다.** 최고 관리자 · 로그인 이력 조회 권한만.
 */
export async function getAccessNoticeFile(ctx: Ctx): Promise<{ filename: string; kind: NoticeKind; bytes: Uint8Array }> {
  if (!canReadAccessNotice(ctx)) throw new NotFound()
  const r = await prisma.appSetting.findUnique({ where: { id: 1 }, select: SELECT })
  if (!r?.accessLocationNoticeFileKey || !r.accessLocationNoticeFilename) throw new NotFound()
  const bytes = await fileStore().get(r.accessLocationNoticeFileKey)
  if (!bytes) throw new NotFound()
  const kind = noticeFileKind(r.accessLocationNoticeFilename, bytes)
  if (!kind) throw new NotFound()
  return { filename: r.accessLocationNoticeFilename, kind, bytes }
}
