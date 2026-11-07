import { z } from 'zod'
import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { clientIp } from '@/core/http/client-ip'
import { createIpAllow } from '../service'

const Input = z.object({
  // 형식 검사와 정규화는 service 가 한다(normalizeCidr). 여기서는 길이만.
  cidr: z.string().trim().min(1, '주소나 대역을 입력해야 합니다.').max(18),
  note: z.string().trim().max(60, '메모는 60자까지입니다.').nullish(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const ip = clientIp(await headers())
  return Response.json(await createIpAllow(ctx, Input.parse(await req.json()), ip), { status: 201 })
})
