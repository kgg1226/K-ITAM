// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import { dayOf } from '@/core/domain/day'
import type { Cia, Grade, PersonStatus } from './dto'

export const GRADES: Grade[] = [1, 2, 3]

export function isGrade(v: unknown): v is Grade {
  return v === 1 || v === 2 || v === 3
}

export function isCia(v: { c: unknown; i: unknown; a: unknown }): v is Cia {
  return isGrade(v.c) && isGrade(v.i) && isGrade(v.a)
}

/**
 * 퇴사로 바꿀 수 있는지.
 * 보유 자산이 남아 있으면 막는다 — 자산을 회수하지 않은 채 퇴사 처리되면 원장이 어긋난다.
 */
export function canMarkLeft(assetCount: number): boolean {
  return assetCount === 0
}

/**
 * 상태 전이. 퇴사에서 나가는 길은 여기 두지 않는다 — 퇴사 되돌리기는 시스템 운영자만, 파기 전에만, 사유를 받아
 * 따로 한다(service `revertPersonLeft`, 01-structure R-23).
 */
export function canChangeStatus(from: PersonStatus, to: PersonStatus): boolean {
  if (from === to) return false
  if (from === 'LEFT') return false
  return true
}

/** 퇴사 되돌리기 사유의 최대 길이(01-structure R-23). service · api · 화면이 같은 값을 쓴다. */
export const REVERT_REASON_MAX = 200

/**
 * 파기 예정일 기본값. 퇴사일로부터 보유기간이 지난 날.
 * 날짜 계산만 하고 저장은 service 가 한다.
 */
export function retainUntilFrom(leftOn: Date, months: number): string {
  const y = leftOn.getUTCFullYear()
  const m = leftOn.getUTCMonth() + months
  // 1월 31일 + 1개월을 그대로 두면 3월 3일로 굴러간다. 그 달의 마지막 날로 맞춘다.
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const d = new Date(Date.UTC(y, m, Math.min(leftOn.getUTCDate(), lastDay)))
  return dayOf(d)!
}

/** 등급이 올라가는 방향인지. 알림 문구를 가르는 데 쓴다. */
export function isUpgrade(before: Cia, after: Cia): boolean {
  return after.c + after.i + after.a > before.c + before.i + before.a
}
