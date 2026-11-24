// 변경 이력 내보내기 파일명의 날짜. 리뷰 01 R-6 (나) —
// UTC 로 자르던 동안 한국 시각 00~09시에 내려받으면 파일명이 전날 날짜였다.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

vi.mock('@/core/auth/require-ctx', () => ({
  requireCtx: async () => (asCtx('u-admin', OLD_ADMIN)),
}))
vi.mock('@/core/app/record/change-log', () => ({
  exportChangesCsv: async () => '﻿일자\r\n',
}))

const { GET } = await import('@/app/api/change-log/export/route')

async function fileNameAt(iso: string): Promise<string> {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
  const res = await GET(new Request('http://localhost/api/change-log/export'))
  return /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? ''
}

afterEach(() => { vi.useRealTimers() })

describe('변경 이력 내보내기 파일명', () => {
  it('한국 시각 오전 8시 30분이면 한국 날짜를 쓴다 (UTC 로는 전날)', async () => {
    // 2026-11-06T23:30Z = 한국 2026-11-07 08:30
    expect(await fileNameAt('2026-11-06T23:30:00Z')).toBe('change-log-2026-11-07.csv')
  })

  it('한국 시각 자정 직후도 그날이다', async () => {
    // 2026-12-31T15:00Z = 한국 2027-01-01 00:00 — 연도까지 바뀌는 자리
    expect(await fileNameAt('2026-12-31T15:00:00Z')).toBe('change-log-2027-01-01.csv')
  })

  it('한국 시각 오후에는 UTC 와 날짜가 같다', async () => {
    expect(await fileNameAt('2026-11-07T05:00:00Z')).toBe('change-log-2026-11-07.csv')
  })
})
