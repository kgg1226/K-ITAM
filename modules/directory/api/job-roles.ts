import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createJobRole, getGradeImpact, getPendingRegrade, listJobRoles } from '../service'

const Grade = z.union([z.literal(1), z.literal(2), z.literal(3)])
const Cia = z.object({ c: Grade, i: Grade, a: Grade })

const CreateInput = z.object({
  name: z.string().trim().min(1).max(60),
  cia: Cia,
  // 위 층 모듈이 함께 보낸 값(`{ <모듈 id>: 값 }`, 03-decisions 13-93). 모양만 본다 — 열어 보지 않고 core 의 갈고리로 넘긴다
  extra: z.record(z.string().max(40), z.unknown()).optional(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // ?impact=<직무 id> 로 부르면 등급을 바꾸기 전 영향 범위를 돌려준다.
  const q = new URL(req.url).searchParams
  const impact = q.get('impact')
  if (impact) {
    return Response.json(await getGradeImpact(ctx, z.string().uuid().parse(impact)))
  }
  // ?pending=<직무 id> 는 아직 등급을 물려받지 못한 자산 수. 일괄 갱신이 끊겼는지 본다.
  const pending = q.get('pending')
  if (pending) {
    return Response.json(await getPendingRegrade(ctx, z.string().uuid().parse(pending)))
  }
  return Response.json(await listJobRoles(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await createJobRole(ctx, CreateInput.parse(await req.json()))
  return new Response(null, { status: 201 })
})
