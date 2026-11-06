import { NextResponse } from 'next/server'
import { requireCtx } from '@/core/auth/require-ctx'

export async function POST(req: Request) {
  await requireCtx()
  const { theme } = await req.json().catch(() => ({ theme: null }))
  if (theme !== 'dark' && theme !== 'light') {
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
