import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { createInstantExport } from '../service'
import { PI_EXPORT_REASONS, PI_MEMO_MAX } from '@/core/domain/pi-access'
import { INSTANT_ROW_LIMIT, INSTANT_SUMMARY_HEADER, INSTANT_TARGETS } from '../rules'

const Body = z.object({
  targets: z.array(z.enum(INSTANT_TARGETS)).min(1).max(INSTANT_TARGETS.length),
  /** 자산 목록에서 고른 자산(03-decisions 13-12). 없으면 전체 */
  assetIds: z.array(z.string().uuid()).max(INSTANT_ROW_LIMIT).nullish(),
  /**
   * 자산 목록 화면의 거르기(03-decisions 13-183) — 이름 → 값들. 아는 이름 · 받는 값만 service 가 자산 목록 화면과 같은 함수로 남겨 다시 거른다.
   * 길이만 여기서 막는다(분류 · 사람 · 조직 id 는 수백 개일 수 있다)
   */
  assetQuery: z.record(z.string().max(32), z.array(z.string().max(200)).max(2000))
    .refine((v) => Object.keys(v).length <= 32).nullish(),
  /** 기간(한국 날짜 ISO) — 변경 이력 · 로그인 이력에만 걸린다. 꼴과 순서는 service 가 본다 */
  period: z.object({ from: z.string().max(10).nullish(), to: z.string().max(10).nullish() }).nullish(),
  /** 변경 이력 화면에서 들고 온 거르기(03-decisions 13-32) — 아는 대상 종류 · 대상 하나만 service 가 남긴다 */
  changes: z.object({ entity: z.array(z.string().max(64)).max(64).nullish(), entityId: z.string().max(64).nullish() }).nullish(),
  mask: z.boolean(),
  /** 가림을 끌 때만 — 개인정보 접속기록의 사유(03-flows 36, 13-289). 판정은 service 가 한다(없으면 400) */
  reason: z.enum(PI_EXPORT_REASONS).nullish(),
  memo: z.string().max(PI_MEMO_MAX).nullish(),
})

/**
 * 즉시 내보내기 — 절대 규칙 7 의 "내보내기" 지점(07-permissions "내려받기 지점" `/api/exports/instant`).
 * 만든 묶음을 곧바로 내려준다. 생성 결과(파일명 · 행 수 · 포함 항목)는 응답 머리에 싣는다.
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const r = await createInstantExport(ctx, Body.parse(await req.json()))
  const res = fileResponse(r.bytes, r.filename, 'application/zip')
  res.headers.set(INSTANT_SUMMARY_HEADER, encodeURIComponent(JSON.stringify(r.summary)))
  return res
})
