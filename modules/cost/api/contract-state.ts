import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zDay, zUuid } from '@/core/http/zod'
import { archiveContract, terminateContract } from '../service'

// 해지와 보관은 다른 일을 한다 — 03-flows 12.
// 해지는 비용을 0 으로 만들고, 보관은 목록에서 치우기만 한다.
// discriminatedUnion 이라야 오류에 어느 칸이 틀렸는지 경로가 남는다 — 06-glossary 오류 문구.
const Input = z.discriminatedUnion('action', [
  z.object({
    version: z.number().int().min(0),
    action: z.literal('TERMINATE'),
    on: zDay,
  }),
  z.object({
    version: z.number().int().min(0),
    action: z.literal('ARCHIVE'),
    archived: z.boolean(),
  }),
])

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  const input = Input.parse(await req.json())

  if (input.action === 'TERMINATE') {
    return Response.json(
      await terminateContract(ctx, { id, version: input.version, on: input.on }),
    )
  }
  await archiveContract(ctx, { id, version: input.version, archived: input.archived })
  return new Response(null, { status: 204 })
})
