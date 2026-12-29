import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { MAP_BODY_MAX_BYTES, MAP_FILE_MAX_BYTES } from '../rules'
import { createNetworkMapVersion } from '../service'
import { ko } from '../locales/ko'

/** 화면에서 그린 그림(03-flows 48) — 글자를 값으로 풀기만 한다. 형식 확인은 service 가 한다 */
function drawingOf(v: FormDataEntryValue | null): unknown {
  if (typeof v !== 'string') return undefined
  try { return JSON.parse(v) } catch { return null }
}

/** 새 판 올리기 — multipart 의 file 하나와 note(03-flows 27), 화면에서 그렸으면 drawing. 크기 한도는 첨부(03-flows 16)와 같다. */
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
  const out = await createNetworkMapVersion(ctx, { filename: file.name, bytes, note: typeof note === 'string' ? note : '', drawing: drawingOf(form.get('drawing')) })
  return Response.json(out, { status: 201 })
})
