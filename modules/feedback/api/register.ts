import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { registerFeedbackIssue } from '../service'

type Params = { params: Promise<{ id: string }> }

const Input = z.object({
  version: z.number().int().min(0),
  title: z.string().max(600),
  body: z.string().max(40_000),
  /** 미리보기에서 고른 묶음(13-131 ③) — 없으면 null */
  bundle: z.number().int().min(1).max(999_999_999).nullable().optional(),
})

/** 확인 — 서버가 다시 거르고 새 이슈 화면 주소를 돌려준다. 상태가 Git 작업 등록이 된다(03-flows 24 "확인") */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  const i = Input.parse(await req.json())
  return Response.json(await registerFeedbackIssue(ctx, { id, version: i.version, title: i.title, body: i.body, bundle: i.bundle ?? null }))
})
