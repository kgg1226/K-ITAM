import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { SOFTWARE_REVIEW_FILE_MAX_BYTES, isSoftwareReviewResult } from '../rules'
import { recordSoftwareReview } from '../service'
import { ko } from '../locales/ko'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/**
 * 보안 검토 기록(03-flows 35, 리뷰 R-239) — multipart 의 `reviewedOn`(YYYY-MM-DD) · `result`(APPROVED · CONDITIONAL · ON_HOLD) ·
 * 검토 문서 `file`(없어도 된다). 크기는 본문을 읽기 전에 본다(첨부와 같다 — 13-176 ①). 권한은 service 가 본다.
 */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const softwareId = Id.parse((await params).id)
  if (Number(req.headers.get('content-length')) > SOFTWARE_REVIEW_FILE_MAX_BYTES + 65_536) {
    return Response.json({ message: ko.reviewTooBig }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  if (!form) throw new Invalid(ko.reviewTooBig)
  const reviewedOn = form.get('reviewedOn')
  if (typeof reviewedOn !== 'string') throw new Invalid(ko.reviewDayShape)
  const result = form.get('result')
  if (!isSoftwareReviewResult(result)) throw new Invalid(ko.reviewNeedResult)
  const f = form.get('file')
  let file: { name: string; bytes: Uint8Array } | undefined
  if (f instanceof File && f.size > 0) {
    if (f.size > SOFTWARE_REVIEW_FILE_MAX_BYTES) throw new Invalid(ko.reviewTooBig)
    file = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }
  }
  return Response.json(await recordSoftwareReview(ctx, { softwareId, reviewedOn, result, file }), { status: 201 })
})
