// 설치 버전 · 업데이트 확인 읽기 — 관리자 설정 머리 · 오늘 할 일(03-decisions 13-315 ③ ④ · 리뷰 R-267, screens "관리자 설정").
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { daysBetween, kstToday } from '@/core/domain/day'
import { judgeReleases, storedReleases } from '@/core/domain/release'
import { APP_VERSION } from '@/core/infra/app-version'
import { installOf } from '@/core/app/record/deploy-record'
import { releaseRepo } from './index'
import { integrationWarn } from '@/core/domain/integration'

/** 관리자 설정 머리의 버전 줄과 "업데이트 확인" 줄 */
export type ReleaseHeadDto = {
  version: string
  /** 그 버전의 첫 성공 배포 — 없으면 null(버전만 보인다) */
  installedAt: string | null
  /** 그 배포의 커밋 7자 — 버전 줄 title */
  commit: string | null
  check:
    | { state: 'OFF' }
    | { state: 'NO_RUN' }
    | { state: 'OK'; latest: string | null; checkedAt: string; newer: { version: string; publishedAt: string } | null }
    | { state: 'FAILING'; days: number; warn: boolean; lastOkAt: string | null; newer: { version: string; publishedAt: string } | null }
}

export async function releaseHead(now = new Date()): Promise<ReleaseHeadDto> {
  const [install, row] = await Promise.all([installOf(APP_VERSION), releaseRepo() ? prisma.releaseCheck.findUnique({ where: { id: 1 } }) : null])
  const base = { version: APP_VERSION, installedAt: install?.at.toISOString() ?? null, commit: install ? install.commit.slice(0, 7) : null }
  if (!releaseRepo()) return { ...base, check: { state: 'OFF' } }
  if (!row) return { ...base, check: { state: 'NO_RUN' } }
  const v = judgeReleases(APP_VERSION, storedReleases(row.releases), now)
  const newer = v.newer ? { version: v.newer.version, publishedAt: v.newer.publishedAt } : null
  if (row.failSince) {
    const days = daysBetween(kstToday(row.failSince), kstToday(now))
    return { ...base, check: { state: 'FAILING', days, warn: integrationWarn(days), lastOkAt: row.okAt?.toISOString() ?? null, newer } }
  }
  return { ...base, check: { state: 'OK', latest: v.latest?.version ?? null, checkedAt: row.checkedAt.toISOString(), newer } }
}

/** 오늘 할 일 "보안 업데이트 미적용" — 최고 관리자만, 끈 설치처는 없음 */
export const canSeeSecurityUpdate = (ctx: Ctx): boolean => isSuperadmin(ctx) && releaseRepo() !== null

export async function securityUpdateLate(now = new Date()): Promise<{ version: string; days: number } | null> {
  if (!releaseRepo()) return null
  const row = await prisma.releaseCheck.findUnique({ where: { id: 1 } })
  return row ? judgeReleases(APP_VERSION, storedReleases(row.releases), now).securityLate : null
}
