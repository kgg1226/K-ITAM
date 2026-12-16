import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { applyPeopleImport, PEOPLE_IMPORT_MAX_BYTES, getPeopleImportPreview } from '../service'
import { ko } from '../locales/ko'

/**
 * 임직원 가져오기(03-flows 14-1, 리뷰 R-176) — multipart 의 `file` 하나. `fingerprint` 가 없으면 미리보기, 있으면 적용이다.
 * 파일은 서버에 남기지 않는다. 크기는 본문을 읽기 전에 본다. 권한은 service 가 본다(없으면 404).
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const len = Number(req.headers.get('content-length') ?? '0')
  // 본문 전체(머리 포함)가 상한을 한참 넘으면 읽지 않는다 — multipart 머리 몫으로 여유 64KB
  if (len > PEOPLE_IMPORT_MAX_BYTES + 65_536) throw new Invalid(ko.importTooBig)
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw new Invalid(ko.importNoFile)
  if (file.size > PEOPLE_IMPORT_MAX_BYTES) throw new Invalid(ko.importTooBig)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const fingerprint = form?.get('fingerprint')
  if (typeof fingerprint === 'string' && fingerprint !== '') {
    return Response.json(await applyPeopleImport(ctx, { bytes, fingerprint }))
  }
  return Response.json(await getPeopleImportPreview(ctx, bytes))
})
