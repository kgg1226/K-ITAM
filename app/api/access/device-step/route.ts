// 기기 확인 상태(03-flows 1 "동시 로그인 · 멀티 디바이스" 순서 2, 13-348 · 리뷰 R-292) — 세션 없이, 비밀번호 단계를 지났다는 쿠키로만.
// 쿠키가 없거나 지났거나 멀티 디바이스가 꺼져 있으면 404. DELETE 는 쿠키를 지운다(기기 등록 화면의 "로그아웃")
import { cookies } from 'next/headers'
import { handler } from '@/core/http/respond'
import { NotFound } from '@/core/domain/errors'
import { STEP_COOKIE } from '@/core/domain/access/multi-device'
import { deviceStepState } from '@/core/app/access/multi-device'

export const GET = handler(async () => {
  const state = await deviceStepState((await cookies()).get(STEP_COOKIE)?.value)
  if (!state) throw new NotFound()
  return Response.json(state)
})

export const DELETE = handler(async () => {
  ;(await cookies()).delete(STEP_COOKIE)
  return new Response(null, { status: 204 })
})
