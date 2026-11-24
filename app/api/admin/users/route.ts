// 사용자별 권한 저장 — 그룹 소속 · 개별 추가 · IP 제한 대상 · 최고 관리자 지정(03-flows 22). 최고 관리자만.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { AREAS } from '@/core/domain/auth/ctx'
import { REASON_MAX, saveUserPermissions } from '@/core/app/access/admin'

const Level = z.number().int().min(0).max(3)

const Input = z.object({
  // user.id 는 Better Auth 가 만든 문자열이라 uuid 로 묶지 않는다.
  userId: z.string().min(1).max(64),
  groupIds: z.array(zUuid).max(50),
  levels: z.object(Object.fromEntries(AREAS.map((a) => [a, Level.optional()]))).strict(),
  ipRestricted: z.boolean(),
  superadmin: z.boolean(),
  reason: z.string().max(REASON_MAX),
  confirmIpOutside: z.boolean().optional(),
})

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await saveUserPermissions(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
