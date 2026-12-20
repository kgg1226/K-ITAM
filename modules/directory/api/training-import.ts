import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { applyTrainingImport, getTrainingImportPreview, PEOPLE_IMPORT_MAX_BYTES } from '../service'
import { ko } from '../locales/ko'

/**
 * 교육 이수 가져오기(03-flows 34, 리뷰 R-238) — multipart 의 `file` 하나. `fingerprint` 가 없으면 미리보기, 있으면 적용이다.
 * 임직원 가져오기와 같은 크기 상한 · 같은 순서. 파일은 서버에 남기지 않는다. 권한은 service 가 본다(없으면 404).
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const len = Number(req.headers.get('content-length') ?? '0')
  if (len > PEOPLE_IMPORT_MAX_BYTES + 65_536) throw new Invalid(ko.importTooBig)
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw new Invalid(ko.importNoFile)
  if (file.size > PEOPLE_IMPORT_MAX_BYTES) throw new Invalid(ko.importTooBig)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const fingerprint = form?.get('fingerprint')
  if (typeof fingerprint === 'string' && fingerprint !== '') {
    return Response.json(await applyTrainingImport(ctx, { bytes, fingerprint }))
  }
  return Response.json(await getTrainingImportPreview(ctx, bytes))
})
