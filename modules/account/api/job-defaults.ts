// 직무 기본 라이선스(02-data-model job_default_plan, 단계 U-8). 편집은 `job_grade` 수정 — 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateJobDefaults } from '../service'

const Id = z.string().uuid()
const Input = z.object({
  items: z.array(z.object({ softwareId: Id, planId: Id.nullable() })).max(200),
})

type Params = { params: Promise<{ roleId: string }> }

/** 그 직무의 기본 라이선스를 통째로 바꾼다. 바뀐 것이 없으면 `changed: false` */
export const PUT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const jobRoleId = Id.parse((await params).roleId)
  return Response.json(await updateJobDefaults(ctx, { jobRoleId, ...Input.parse(await req.json()) }))
})
