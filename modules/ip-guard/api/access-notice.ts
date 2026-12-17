import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getAccessNoticeFile } from '@/core/app/settings/access-location'

/** 공지문 내려받기 — 절대 규칙 7 의 "첨부 다운로드" 지점. 최고 관리자 · 로그인 이력 조회 권한만(판정은 core, 없으면 404) */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  const f = await getAccessNoticeFile(ctx)
  return fileResponse(f.bytes, f.filename)
})
