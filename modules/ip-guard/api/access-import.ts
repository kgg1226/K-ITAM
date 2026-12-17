import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { applyAccessImport, getAccessImportPreview } from '../service'
import { ACCESS_IMPORT_MAX_BYTES } from '../rules'
import { ko } from '../locales/ko'

/**
 * 접속 위치 가져오기(03-flows 30, 리뷰 R-195) — multipart 의 `file` 하나. `fingerprint` 가 없으면 미리보기, 있으면 적용이다(임직원 가져오기와
 * 같은 꼴). 파일은 서버에 남기지 않는다. 크기는 본문을 읽기 전에 본다. 권한 · 켜짐은 service 가 본다(권한 없으면 404).
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  if (Number(req.headers.get('content-length') ?? '0') > ACCESS_IMPORT_MAX_BYTES + 65_536) throw new Invalid(ko.access.importTooBig)
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw new Invalid(ko.access.importNoFile)
  if (file.size > ACCESS_IMPORT_MAX_BYTES) throw new Invalid(ko.access.importTooBig)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const fingerprint = form?.get('fingerprint')
  if (typeof fingerprint === 'string' && fingerprint !== '') {
    return Response.json(await applyAccessImport(ctx, { bytes, fingerprint }))
  }
  return Response.json(await getAccessImportPreview(ctx, bytes))
})
