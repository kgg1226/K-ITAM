// 자산 상세 "구매 정보" 의 개별 구매가 · 취득일 저장(02-data-model `asset.purchasePrice`, 03-decisions 7-3, 단계 U-7).
// 판정(`cost.purchase` 공개 범위 · `cost` 수정)과 계약 연동 확인은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zDay, zUuid } from '@/core/http/zod'
import { updateAssetPurchase } from '../service'

const Input = z.object({
  version: z.number().int().min(0),
  /**
   * 원 단위 정수 글자. 비우면 개별 구매가를 지운다. 0 이상 정수 · 상한 판정은 service 의 `purchasePriceOf` 한 곳이다 — 자산 등록과 같은 판정 ·
   * 문구이고, 거절할 때 칸 키 `purchasePrice` 를 실어 화면이 그 칸에 오류를 잇는다(13-407 ③ · 13-440 · 리뷰 R-401)
   */
  purchasePrice: z.string().nullable(),
  purchasedAt: zDay.nullable(),
})

type Params = { params: Promise<{ id: string }> }

export const PUT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const assetId = zUuid.parse((await params).id)
  await updateAssetPurchase(ctx, { assetId, ...Input.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
