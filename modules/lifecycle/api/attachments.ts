import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { ATTACHMENT_BODY_MAX_BYTES, ATTACHMENT_MAX_BYTES, createAttachment } from '../service'

const Id = z.string().uuid()

/** 10MB 를 넘은 파일은 어디서 막히든 이 말 하나다(03-flows 16 · 13-176 ①) */
const TOO_BIG = '10MB 까지 받습니다.'

/** 올리기 — multipart 의 file 하나와 assetId·contractId 중 하나(03-flows 16). */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // 본문이 상한을 넘으면 읽기 전에 막는다 — 앱의 proxy 가 상한에서 본문을 잘라, 읽으면 깨진 양식이 된다(13-176 ①)
  if (Number(req.headers.get('content-length')) > ATTACHMENT_BODY_MAX_BYTES) {
    return Response.json({ message: TOO_BIG }, { status: 413 })
  }
  // 본문을 읽지 못한 것은 파일을 고르지 않은 것이 아니다 — 잘렸거나 깨진 본문이다
  const form = await req.formData().catch(() => null)
  if (!form) throw new Invalid(`파일을 읽지 못했습니다. ${TOO_BIG}`)
  const file = form.get('file')
  if (!(file instanceof File)) throw new Invalid('파일을 선택해야 합니다.')
  if (file.size > ATTACHMENT_MAX_BYTES) throw new Invalid(TOO_BIG)
  const assetId = form.get('assetId')
  const contractId = form.get('contractId')
  const target = typeof assetId === 'string' && assetId
    ? { assetId: Id.parse(assetId) }
    : typeof contractId === 'string' && contractId
      ? { contractId: Id.parse(contractId) }
      : null
  if (!target) throw new Invalid('어디에 붙일지 정해야 합니다.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  return Response.json(await createAttachment(ctx, { target, filename: file.name, bytes }), { status: 201 })
})
