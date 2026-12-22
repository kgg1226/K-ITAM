// 운영 서버 OS 업데이트 적용 기록(02-data-model "os_update_record", 05-operations "서버 OS 업데이트", 03-decisions 13-312 · 리뷰 R-264).
// 쓰기는 서버 명령(`npm run os:record`)만 — 호스트의 ops/os-update.sh 가 적용 명령 끝에 요청을 받는 벌 컨테이너에서 부른다.
// 화면 · api 로 열지 않는다. 읽기는 정기 점검 "서버 OS 업데이트" 줄(core/app/record/periodic-check)이 한다.
// 기록 표다 — 고치거나 지우지 않는다(앱 역할은 INSERT · SELECT 만, 13-268).
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { osUpdateWindow, type OsUpdateInput, type OsUpdateResult } from '@/core/domain/os-update'

/** 적용 한 건을 남긴다. 인자 검사는 부르는 쪽(`parseOsUpdateArgs`)이 먼저 한다. 사람 정보는 받지도 적지도 않는다 */
export async function recordOsUpdate(input: OsUpdateInput, at = new Date()): Promise<{ id: string }> {
  return prisma.osUpdateRecord.create({
    data: { at, fromVersion: input.from, toVersion: input.to, result: input.result },
    select: { id: true },
  })
}

export type OsUpdateRow = { at: Date; from: string; to: string; result: OsUpdateResult }

/** 매월 대상 기간(`YYYY-MM`)의 적용 기록 가운데 가장 늦은 한 줄 — 없으면 null(03-flows 26 "서버 OS 업데이트 줄") */
export async function latestOsUpdateFor(
  period: string, tx: Pick<Prisma.TransactionClient, 'osUpdateRecord'> = prisma,
): Promise<OsUpdateRow | null> {
  const row = await tx.osUpdateRecord.findFirst({
    where: { at: osUpdateWindow(period) },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    select: { at: true, fromVersion: true, toVersion: true, result: true },
  })
  return row ? { at: row.at, from: row.fromVersion, to: row.toVersion, result: row.result } : null
}
