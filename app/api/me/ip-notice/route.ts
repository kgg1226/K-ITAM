import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateIpGuardNotice } from '@/core/app/access/notice'

/** IP 제한 설정 권유를 30일 동안 끈다(03-flows 2). ip_setting 이 core 표라 모듈 api 가 아니다. */
export const POST = handler(async () => {
  await updateIpGuardNotice(await requireCtx())
  return new Response(null, { status: 204 })
})
