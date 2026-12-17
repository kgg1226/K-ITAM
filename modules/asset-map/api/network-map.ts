import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { MAP_BODY_MAX_BYTES, MAP_FILE_MAX_BYTES } from '../rules'
import { createNetworkMapVersion } from '../service'
import { ko } from '../locales/ko'

/** 새 판 올리기 — multipart 의 file 하나와 note(03-flows 27). 크기 한도는 첨부(03-flows 16)와 같다. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // 본문이 상한을 넘으면 읽기 전에 막는다 — 잘린 본문은 깨진 양식이 된다(첨부와 같은 까닭, 13-176 ①)
  if (Number(req.headers.get('content-length')) > MAP_BODY_MAX_BYTES) {
    return Response.json({ message: ko.mapFileTooBig }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  if (!form) throw new Invalid(`${ko.mapFailed} ${ko.mapFileTooBig}`)
  const file = form.get('file')
  if (!(file instanceof File)) throw new Invalid(ko.mapFilePick)
  if (file.size > MAP_FILE_MAX_BYTES) throw new Invalid(ko.mapFileTooBig)
  const note = form.get('note')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const out = await createNetworkMapVersion(ctx, { filename: file.name, bytes, note: typeof note === 'string' ? note : '' })
  return Response.json(out, { status: 201 })
})
