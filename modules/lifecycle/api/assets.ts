import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zDay } from '@/core/http/zod'
import { listAssets, registerAsset } from '../service'
import { queryRecord } from '@/core/domain/multi-filter'
import { OS_DETAIL_MAX } from '@/core/domain/asset/os-detail'

const AssetInput = z.object({
  name: z.string().trim().min(1).max(120),
  serial: z.string().trim().min(1).max(120).nullable(),
  classId: z.string().uuid().nullable(),
  attrs: z.record(z.string(), z.unknown()),
  model: z.string().trim().max(120).nullable(),
  osProduct: z.string().trim().max(60).nullable(),
  osRelease: z.string().trim().max(60).nullable(),
  osEdition: z.string().trim().max(60).nullable(),
  // OS 상세 버전(13-444 · R-414) — 빠지면 그대로. 기록일은 받지 않는다(서버가 정한다)
  osDetail: z.string().trim().max(OS_DETAIL_MAX).nullable().optional(),
  warrantyUntil: zDay.nullable(),
  eolUntil: zDay.nullable(),
  // 등록 · 수정 칸의 관리 책임자 고르기(03-flows 21, 리뷰 R-53) — 최고 관리자가 아니면 service 가 404 로 거절한다
  manager: z.object({ personId: z.string().uuid(), reason: z.string().max(200).nullable().optional() }).optional(),
  // 도메인 · 인증서 자동 확인 켜고 끄기(03-flows 33 · R-237) — 대상 분류가 아니면 service 가 무시한다
  domainAuto: z.boolean().optional(),
})

// 질의도 검증한다. 걸러내지 않으면 uuid 가 아닌 classId 가 Prisma 까지 내려가 500 이 된다.
const AssetQuery = z.object({
  classId: z.string().uuid().optional(),
  opStatus: z.enum(['IN_STOCK', 'IN_USE', 'WIPE_REQUIRED', 'REPAIR', 'DISPOSED']).optional(),
  incidentStatus: z.enum(['NONE', 'SUSPECT_LOST', 'INVESTIGATING', 'LOST']).optional(),
  holderId: z.string().uuid().optional(),
  orgId: z.string().uuid().optional(),
  auditUnchecked: z.enum(['1']).transform(() => true).optional(),
  // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 자산(단계 U-5b)
  managerLeft: z.enum(['1']).transform(() => true).optional(),
  warranty: z.enum(['month', 'past']).optional(),
  // 내용연수 만료는 "올해" · "내년" 도(한국 시간 달력 해, 03-decisions 13-199 ①)
  eol: z.enum(['month', 'past', 'thisYear', 'nextYear']).optional(),
  q: z.string().trim().min(1).max(120).optional(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  // 빈 문자열은 "고르지 않음" 이다. zod 에 넘기기 전에 떨어뜨린다. 같은 이름이 여럿이면 첫 값, 널 문자 제거(13-425 ④ · 리뷰 R-382)
  const raw = queryRecord(p)
  return Response.json(await listAssets(ctx, AssetQuery.parse(raw)))
})

// 등록만 — 등록 칸 안의 위 층 조각(`asset.new`)이 실은 값(`{ <모듈 id>: 값 }`, 예: cost 의 취득일). 열어 보지 않고 core 의 갈고리로 넘긴다(13-198)
const AssetCreate = AssetInput.extend({ extra: z.record(z.string().max(40), z.unknown()).optional() })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await registerAsset(ctx, AssetCreate.parse(await req.json())), { status: 201 })
})

export { AssetInput }
