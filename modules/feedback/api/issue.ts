import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { updateFeedbackIssue } from '../service'

type Params = { params: Promise<{ id: string }> }

const Input = z.object({
  version: z.number().int().min(0),
  issueUrl: z.string().max(500).nullable(),
})

/** 이슈 주소 붙이기 — 그 저장소의 이슈 번호 꼴만, 빈 값이면 지운다(03-flows 24 "이슈 주소") */
export const PUT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  const i = Input.parse(await req.json())
  return Response.json(await updateFeedbackIssue(ctx, { id, version: i.version, issueUrl: i.issueUrl }))
})
