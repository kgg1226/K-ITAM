import { z } from 'zod'
import { zDay } from '@/core/http/zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { queryText } from '@/core/domain/multi-filter'
import { handler } from '@/core/http/respond'
import {
  createPerson, getHolderImpact, getPendingHolderRegrade, listPeople, listPeopleToPick, PICK_SCOPES,
} from '../service'

const STATUS = z.enum(['ACTIVE', 'ON_LEAVE', 'LEFT'])

const CreateInput = z.object({
  email: z.string().trim().email().max(120),
  name: z.string().trim().min(1).max(60),
  orgId: z.string().uuid().nullable(),
  jobRoleId: z.string().uuid().nullable(),
  // 직책(리뷰 R-54) — 자유 입력. 40자 · 공백 처리는 service 가 본다(앞뒤 공백을 뺀 길이)
  title: z.string().max(200).nullable().optional(),
  // 고용 형태 · 소속 업체 · 종료 예정일(03-flows 39 · 리뷰 R-254) — 업체 60자 · 임직원 금지는 service 가 본다
  employment: z.enum(['EMPLOYEE', 'EXTERNAL']).optional(),
  vendor: z.string().max(200).nullable().optional(),
  endsOn: zDay.nullable().optional(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const Id = z.string().uuid()

  // ?impact=<임직원 id> 는 직무를 옮기면 함께 갱신될 보유 자산 수.
  const impact = p.get('impact')
  if (impact) return Response.json(await getHolderImpact(ctx, Id.parse(impact)))

  // ?pending=<임직원 id> 는 아직 새 직무 등급을 받지 못한 보유 자산 수.
  const pending = p.get('pending')
  if (pending) return Response.json(await getPendingHolderRegrade(ctx, Id.parse(pending)))

  // ?pick=<범위>&q=<검색어> 는 검색형 사람 선택의 후보 최대 20명(03-decisions 13-362 · 리뷰 R-280)
  const pick = p.get('pick')
  // 조직장 칸(`orgHead`)은 &org=<조직 id> 로 그 조직을 정한다(13-367 ③)
  if (pick) {
    const org = p.get('org')
    return Response.json(await listPeopleToPick(ctx, z.enum(PICK_SCOPES).parse(pick), z.string().max(60).nullable().parse(queryText(p.get('q')) ?? null),
      { orgId: org ? Id.parse(org) : undefined }))
  }

  const status = p.get('status')
  return Response.json(
    await listPeople(ctx, {
      status: status ? STATUS.parse(status) : undefined,
      orgId: p.get('orgId') ? z.string().uuid().parse(p.get('orgId')) : undefined,
    }),
  )
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createPerson(ctx, input), { status: 201 })
})
