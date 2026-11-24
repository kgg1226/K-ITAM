// 모듈이 core 의 `app_setting` 칸 하나를 읽고 쓰는 창구(04-architecture "CIA 점수 기준 문구 (7-7)", 단계 U-8).
// `app_setting` 은 core 의 표라 모듈이 prisma 로 바로 쓰지 않는다 — 구매가를 `cost` 가 core 자산 저장소로 쓰는 것과 같다.
// **권한은 부르는 모듈이 본다** — 값의 뜻과 권한 항목을 아는 쪽이 판정한다(CIA 기준 문구는 `directory` 가 `job_grade` 수정으로,
// 직무 기본 라이선스 자동 요청은 `account` 가 `software` 수정으로). 저장과 이력(`SETTING_UPDATE`)이 한 트랜잭션이다(절대 규칙 6).
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { writeChangeLog } from '@/core/app/record/change-log'

/** 열쇠를 정렬해 글자로 — jsonb 가 바꾼 열쇠 순서 때문에 같은 값을 다르다고 보지 않게 */
function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`
}

/** CIA 점수 기준 문구의 저장값 그대로(03-decisions 7-7). 비어 있거나 모양이 어긋나면 `directory` 가 기본 문구로 채운다 */
export async function readCiaCriteria(): Promise<unknown> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { ciaCriteria: true } })
  return row?.ciaCriteria ?? null
}

/** 직무 기본 라이선스 자동 요청을 켠 시각(05-questions U8-2 (나)). 비면 꺼짐 */
export async function readJobDefaultRequestsFrom(): Promise<Date | null> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { jobDefaultRequestsFrom: true } })
  return row?.jobDefaultRequestsFrom ?? null
}

/**
 * CIA 점수 기준 문구를 저장한다. `null` 이면 기본 문구로 되돌린다. 바뀐 것이 없으면 아무것도 남기지 않고 `false`.
 * 부르는 쪽이 `job_grade` 수정 권한을 먼저 본다.
 */
export async function saveCiaCriteria(ctx: Ctx, value: Record<string, unknown> | null): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { ciaCriteria: true } })
    const from = before.ciaCriteria ?? null
    // jsonb 는 열쇠 순서를 바꿔 저장한다 — 순서와 상관없이 비교한다
    if (stable(from) === stable(value)) return false
    await tx.appSetting.update({
      where: { id: 1 },
      data: { ciaCriteria: value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue) },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: 'ciaCriteria', type: 'SETTING_UPDATE', label: 'CIA 점수 기준 문구', action: 'UPDATE',
      before: { ciaCriteria: from }, after: { ciaCriteria: value },
    })
    return true
  })
}

/**
 * 직무 기본 라이선스 자동 요청을 켜거나 끈다 — 켜면 지금 시각, 끄면 비운다. 이미 그 상태면 아무것도 남기지 않고 `false`
 * (켠 시각을 다시 밀지 않는다 — 켠 시각 이후에 직무가 정해진 사람이 대상이라 시각이 바뀌면 대상이 바뀐다).
 * 부르는 쪽이 `software` 수정 권한을 먼저 본다.
 */
export async function saveJobDefaultRequests(ctx: Ctx, on: boolean): Promise<{ changed: boolean; from: Date | null }> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({
      where: { id: 1 }, create: {}, update: {}, select: { jobDefaultRequestsFrom: true },
    })
    const was = before.jobDefaultRequestsFrom
    if ((was !== null) === on) return { changed: false, from: was }
    const next = on ? new Date() : null
    await tx.appSetting.update({ where: { id: 1 }, data: { jobDefaultRequestsFrom: next } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: 'jobDefaultRequestsFrom', type: 'SETTING_UPDATE', label: '직무 기본 라이선스 자동 요청',
      action: 'UPDATE', before: { jobDefaultRequestsFrom: was }, after: { jobDefaultRequestsFrom: next },
    })
    return { changed: true, from: next }
  })
}
