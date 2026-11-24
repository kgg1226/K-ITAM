import { NextResponse } from 'next/server'
import { requireCtx } from '@/core/auth/require-ctx'
import { readTheme } from '@/core/domain/theme'

export async function POST(req: Request) {
  await requireCtx()
  const body = await req.json().catch(() => null)
  // 라이트 · 다크 · 기기 설정 따름 셋만 받는다(design-system "테마").
  const theme = readTheme((body as { theme?: unknown } | null)?.theme)
  if (!theme) {
    return NextResponse.json({ error: 'BAD_THEME' }, { status: 400 })
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.set('theme', theme, {
    httpOnly: false,          // 화면에서도 읽어 즉시 반영한다
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })
  return res
}
