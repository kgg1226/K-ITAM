// 업무 도구 연결 정보 표(02-data-model `seat_sync_connection`, 03-flows 41 · 14-3, 03-decisions 13-357 ④ · 리뷰 R-300).
// 업무 도구 시트 자동 반영(account, 층 1)과 임직원 자동 반영(directory, 층 0)이 함께 읽는다 — 층 0 이 층 1 의 표를 읽을 수 없어
// 표의 주인을 core 로 두고, 읽기 · 쓰기는 이 창구로만 한다. 권한 판정은 부르는 쪽(최고 관리자 · 기능 켜짐)이 한다.
// 평문 연결 정보는 `openWorkspaceConn` 만 돌려준다 — 서버 안의 수집 작업 전용이고 dto · 로그 · 변경 이력에 싣지 않는다(절대 규칙 2 · 9).

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { open as openSecret, SecretBoxError } from '@/core/infra/secret-box'
import type { SeatConn, SeatProvider } from '@/core/app/workspace/http'

/** 저장한 연결 정보 → 평문. 열지 못하면(키 교체 · 다른 키) 로그 한 줄 뒤 null — 수집이 CONFIG 로 실패한다 */
export async function openWorkspaceConn(provider: SeatProvider): Promise<SeatConn | null> {
  const row = await prisma.seatSyncConnection.findUnique({ where: { provider }, select: { sealed: true } })
  if (!row) return null
  try {
    const conn = JSON.parse(openSecret(row.sealed)) as SeatConn
    return conn.provider === provider ? conn : null
  } catch (e) {
    log.warn({ provider, reason: e instanceof SecretBoxError ? e.reason : 'PARSE' }, '저장한 업무 도구 연결 정보를 열지 못했다')
    return null
  }
}

/** 연결 정보가 있는가 — 공급자를 주지 않으면 어느 쪽이든 */
export async function hasWorkspaceConn(provider?: SeatProvider): Promise<boolean> {
  return (await prisma.seatSyncConnection.count({ where: provider ? { provider } : {} })) > 0
}

/** 외부 연동 줄이 보일 것 — 암호문은 싣지 않는다 */
export function listWorkspaceConnMeta(): Promise<{ provider: SeatProvider; hint: string; savedAt: Date; savedBy: string | null; missing: string[] }[]> {
  return prisma.seatSyncConnection.findMany({ select: { provider: true, hint: true, savedAt: true, savedBy: true, missing: true } })
}

type Tx = Prisma.TransactionClient

/** 넣기 · 바꾸기 — 앞 힌트를 돌려준다(변경 이력의 이전 값). 부르는 쪽의 트랜잭션 안에서 */
export async function saveWorkspaceConn(
  tx: Tx, row: { provider: SeatProvider; sealed: string; hint: string; savedAt: Date; savedBy: string | null; missing: string[] },
): Promise<{ hint: string } | null> {
  const before = await tx.seatSyncConnection.findUnique({ where: { provider: row.provider }, select: { hint: true } })
  const data = { sealed: row.sealed, hint: row.hint, savedAt: row.savedAt, savedBy: row.savedBy, missing: row.missing }
  await tx.seatSyncConnection.upsert({ where: { provider: row.provider }, create: { provider: row.provider, ...data }, update: data })
  return before
}

/** 지우기 — 없으면 null */
export async function removeWorkspaceConn(tx: Tx, provider: SeatProvider): Promise<{ hint: string } | null> {
  const before = await tx.seatSyncConnection.findUnique({ where: { provider }, select: { hint: true } })
  if (!before) return null
  await tx.seatSyncConnection.delete({ where: { provider } })
  return before
}

/** 암호화 키 교체 뒤 다시 잠글 줄 — `npm run secret:reseal` 만 쓴다. 다시 잠그기(`resealWorkspaceConn`)는 Intune 다른 앱 등록 저장 · 삭제도 쓴다(리뷰 R-316) */
export function listSealedWorkspaceConns(): Promise<{ provider: SeatProvider; sealed: string }[]> {
  return prisma.seatSyncConnection.findMany({ select: { provider: true, sealed: true } })
}

export async function resealWorkspaceConn(tx: Tx, provider: SeatProvider, sealed: string): Promise<void> {
  await tx.seatSyncConnection.update({ where: { provider }, data: { sealed } })
}
