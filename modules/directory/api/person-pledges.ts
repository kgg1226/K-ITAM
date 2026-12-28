import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { PLEDGE_FILE_MAX_BYTES } from '../rules'
import { recordPledge } from '../service'
import { ko } from '../locales/ko'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/**
 * 보안 서약 기록(03-flows 34 "서약 입력", 리뷰 R-238) — multipart 의 `signedOn`(YYYY-MM-DD)과 서약서 `file`(없어도 된다).
 * 크기는 본문을 읽기 전에 본다(첨부와 같다 — 13-176 ①). 권한은 service 가 본다(없으면 404).
 */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const personId = Id.parse((await params).id)
  if (Number(req.headers.get('content-length')) > PLEDGE_FILE_MAX_BYTES + 65_536) {
    return Response.json({ message: ko.pledgeTooBig }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  if (!form) throw new Invalid(ko.pledgeTooBig)
  const signedOn = form.get('signedOn')
  if (typeof signedOn !== 'string') throw new Invalid(ko.pledgeDayShape)
  const f = form.get('file')
  let file: { name: string; bytes: Uint8Array } | undefined
  if (f instanceof File && f.size > 0) {
    if (f.size > PLEDGE_FILE_MAX_BYTES) throw new Invalid(ko.pledgeTooBig)
    file = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }
  }
  return Response.json(await recordPledge(ctx, { personId, signedOn, file }), { status: 201 })
})
