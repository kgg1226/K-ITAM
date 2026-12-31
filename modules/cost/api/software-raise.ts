// 소프트웨어의 "내년 예상 인상률(%)" 저장(02-data-model `expectedRaisePct`, 03-decisions 13-189 · 13-221, 리뷰 R-122).
// 판정(금액 공개 범위 · 관리 책임자는 자동 값이 없을 때만)과 범위 · 자리수는 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { updateSoftwareRaise } from '../service'

const Input = z.object({
  version: z.number().int().min(0),
  /** 글자로 받는다(−50 ~ 100, 소수 한 자리). null 이면 비움(자동) */
  expectedRaisePct: z.string().trim().max(8, '내년 예상 인상률은 -50 ~ 100 사이의 숫자로 입력합니다.').nullable(),
})

type Params = { params: Promise<{ id: string }> }

export const PUT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const softwareId = zUuid.parse((await params).id)
  await updateSoftwareRaise(ctx, { softwareId, ...Input.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
