import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { createImport, listImports, MAX_BYTES } from '../service'

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listImports(ctx))
})

/** 올리기 — multipart 의 file 하나. 원본을 저장하고 미리보기 묶음을 만든다. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw new Invalid('CSV 파일을 선택해야 합니다.')
  if (file.size > MAX_BYTES) throw new Invalid('1MB 까지 받습니다. 파일을 나눠 업로드하십시오.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  return Response.json(await createImport(ctx, { filename: file.name, bytes }), { status: 201 })
})
