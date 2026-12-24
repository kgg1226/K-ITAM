import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { SECURITY_FILE_MAX_BYTES, SECURITY_RESULTS, type SecurityResult } from '../rules'
import { recordContractSecurity } from '../service'
import { ko } from '../locales/ko'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/**
 * 보안 조항 기록(03-flows 44, 리뷰 R-275) — multipart 의 `checkedOn`(YYYY-MM-DD) · `result`(INCLUDED · GENERAL · NONE · NOT_NEEDED) ·
 * `memo`(해당 없음이면 필수) · 협약서 `file`(없어도 된다). 크기는 본문을 읽기 전에 본다(첨부와 같다 — 13-176 ①). 권한 · 기능은 service 가 본다.
 */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const contractId = Id.parse((await params).id)
  if (Number(req.headers.get('content-length')) > SECURITY_FILE_MAX_BYTES + 65_536) {
    return Response.json({ message: ko.securityTooBig }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  if (!form) throw new Invalid(ko.securityTooBig)
  const checkedOn = form.get('checkedOn')
  if (typeof checkedOn !== 'string') throw new Invalid(ko.securityDayShape)
  const result = form.get('result')
  if (typeof result !== 'string' || !(SECURITY_RESULTS as readonly string[]).includes(result)) throw new Invalid(ko.securityResultBad)
  const memo = form.get('memo')
  const f = form.get('file')
  let file: { name: string; bytes: Uint8Array } | undefined
  if (f instanceof File && f.size > 0) {
    if (f.size > SECURITY_FILE_MAX_BYTES) throw new Invalid(ko.securityTooBig)
    file = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }
  }
  return Response.json(await recordContractSecurity(ctx, {
    contractId, checkedOn, result: result as SecurityResult, memo: typeof memo === 'string' ? memo : null, file,
  }), { status: 201 })
})
