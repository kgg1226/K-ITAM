// 임직원 자동 반영을 처음 켤 때의 확인 창(screens 관리자 설정 기능 예외, 03-flows 14-3 · 13-357 ③ · 리뷰 R-300).
// 기능이 꺼진 동안 부르므로 기능 주소 밖(`/api/directory/people-sync-setup`)에 둔다. 최고 관리자만 — 아니면 404(service)
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { confirmPeopleSync, getPeopleSyncPreview } from '../service'

const Confirm = z.object({ reason: z.string().max(1000) })

/** 미리보기 — 공급자 목록을 읽어 판정만 돌린다(저장하지 않음) */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await getPeopleSyncPreview(ctx))
})

/** [등록] — 기능을 켜고 같은 판정을 저장까지 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await confirmPeopleSync(ctx, Confirm.parse(await req.json())))
})
