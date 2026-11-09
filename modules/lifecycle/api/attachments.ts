import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { ATTACHMENT_MAX_BYTES, createAttachment } from '../service'

const Id = z.string().uuid()

/** 올리기 — multipart 의 file 하나와 assetId·contractId 중 하나(03-flows 16). */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw new Invalid('파일을 골라야 합니다.')
  if (file.size > ATTACHMENT_MAX_BYTES) throw new Invalid('10MB 까지 받습니다.')
  const assetId = form?.get('assetId')
  const contractId = form?.get('contractId')
  const target = typeof assetId === 'string' && assetId
    ? { assetId: Id.parse(assetId) }
    : typeof contractId === 'string' && contractId
      ? { contractId: Id.parse(contractId) }
      : null
  if (!target) throw new Invalid('어디에 붙일지 정해야 합니다.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  return Response.json(await createAttachment(ctx, { target, filename: file.name, bytes }), { status: 201 })
})
