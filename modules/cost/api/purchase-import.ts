import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { applyPurchaseImport, getPurchaseImportPreview, PURCHASE_IMPORT_MAX_BYTES } from '../service'
import { ko } from '../locales/ko'

/**
 * 구매 정보 가져오기(03-flows 14-2, 리뷰 R-192) — multipart 의 `file` 하나. `fingerprint` 가 없으면 미리보기, 있으면 적용이다.
 * 파일은 서버에 남기지 않는다. 크기는 본문을 읽기 전에 본다. 권한은 service 가 본다(`cost` 수정 없으면 404, 자산마다 관리 책임자 판정).
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const len = Number(req.headers.get('content-length') ?? '0')
  // 본문 전체(머리 포함)가 상한을 한참 넘으면 읽지 않는다 — multipart 머리 몫으로 여유 64KB
  if (len > PURCHASE_IMPORT_MAX_BYTES + 65_536) throw new Invalid(ko.purchaseImport.tooBig)
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw new Invalid(ko.purchaseImport.noFile)
  if (file.size > PURCHASE_IMPORT_MAX_BYTES) throw new Invalid(ko.purchaseImport.tooBig)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const fingerprint = form?.get('fingerprint')
  if (typeof fingerprint === 'string' && fingerprint !== '') {
    return Response.json(await applyPurchaseImport(ctx, { bytes, fingerprint }))
  }
  return Response.json(await getPurchaseImportPreview(ctx, bytes))
})
