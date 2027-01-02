import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listHwSupport, upsertHwSupport } from '../service'

const Input = z.object({
  model: z.string().trim().min(1, '모델명을 입력해야 합니다.').max(120),
  // 제품과 릴리스를 한 칸에 `windows 11-24h2` 로 보낸다(화면은 선택 칸 두 개를 잇는다, 13-450). 형식 검사는 service 가 한 번 더 한다.
  maxOs: z.string().trim().min(1, '설치 가능한 최신 OS를 입력하십시오.').max(60),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listHwSupport(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await upsertHwSupport(ctx, Input.parse(await req.json())), { status: 201 })
})
