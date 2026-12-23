// AWS 읽기 연결의 접근 키(03-flows 38 "자격 · 키 저장", 03-decisions 13-342 · 리뷰 R-288) — 최고 관리자만. 아니면 404.
// 저장은 연결 확인 뒤에만(실패하면 400 · 저장 안 함). 비밀 접근 키는 응답 · 로그 어디에도 돌려주지 않는다 — 응답은 끝 4자리와 빠진 권한뿐
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { cloudCredential, deleteCloudKey, saveCloudKey } from '@/core/app/cloud/credential'

const Save = z.object({
  accessKeyId: z.string().max(128),
  secretAccessKey: z.string().max(128),
  reason: z.string().max(1000),
})
const Remove = z.object({ reason: z.string().max(1000) })

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await cloudCredential(ctx))
})

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveCloudKey(ctx, Save.parse(await req.json())))
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteCloudKey(ctx, Remove.parse(await req.json()))
  return new Response(null, { status: 204 })
})
