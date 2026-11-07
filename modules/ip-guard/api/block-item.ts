import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { escalateBlock, releaseBlock } from '../service'

type Params = { params: Promise<{ id: string }> }

const Input = z.object({
  action: z.enum(['release', 'escalate']),
  version: z.number().int().min(0),
})

/** 해제 또는 영구 전환. 둘 다 수행자와 시각이 남는다(03-flows 3). */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  const { action, version } = Input.parse(await req.json())
  if (action === 'release') await releaseBlock(ctx, id, { version })
  else await escalateBlock(ctx, id, { version })
  return new Response(null, { status: 204 })
})
