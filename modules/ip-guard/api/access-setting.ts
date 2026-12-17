import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { Invalid } from '@/core/domain/errors'
import { NOTICE_BODY_MAX_BYTES, NOTICE_MAX_BYTES } from '@/core/domain/access-location'
import { disableAccessLocation, enableAccessLocation, setAccessLocationCityCheck } from '@/core/app/settings/access-location'
import { ko } from '../locales/ko'

/**
 * 접속 위치 기록 켜기 · 공지 교체(POST multipart — `file` · `date` · `method`), 끄기(DELETE `{ reason }`), 도시 판정(PATCH `{ cityCheck }`).
 * 최고 관리자만 — 판정은 core 가 한다(없으면 404). 셋 중 빈 칸이 있으면 400(03-flows 30 "켜기").
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // 본문이 상한을 넘으면 읽기 전에 막는다 — 잘린 본문은 깨진 양식이 된다(첨부와 같은 까닭, 13-176 ①)
  if (Number(req.headers.get('content-length') ?? '0') > NOTICE_BODY_MAX_BYTES) {
    return Response.json({ message: ko.accessLocation.noticeTooBig }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  if (!form) throw new Invalid(ko.accessLocation.noticeMissing)
  const file = form.get('file')
  const picked = file instanceof File && file.size > 0 ? file : null
  if (picked && picked.size > NOTICE_MAX_BYTES) throw new Invalid(ko.accessLocation.noticeTooBig)
  const text = (k: string) => { const v = form.get(k); return typeof v === 'string' && v.trim() ? v.trim() : null }
  await enableAccessLocation(ctx, {
    file: picked ? { name: picked.name, bytes: new Uint8Array(await picked.arrayBuffer()) } : null,
    date: text('date'), method: text('method'),
  })
  return new Response(null, { status: 204 })
})

const Off = z.object({ reason: z.string().max(1000) })

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await disableAccessLocation(ctx, Off.parse(await req.json()).reason)
  return new Response(null, { status: 204 })
})

const City = z.object({ cityCheck: z.boolean() })

export const PATCH = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await setAccessLocationCityCheck(ctx, City.parse(await req.json()).cityCheck))
})
