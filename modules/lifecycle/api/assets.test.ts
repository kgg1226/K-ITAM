import { describe, expect, it, vi } from 'vitest'
import { toResponse } from '@/core/http/respond'
import { DuplicateAsset } from '@/core/domain/errors'
import { AssetInput } from './assets'

// 거름 스키마만 본다 — 라우트 파일이 들이는 로그인 · DB 는 부르지 않으므로 빈 것으로 바꾼다(DB 없이 도는 단위 테스트)
vi.mock('@/core/auth/require-ctx', () => ({ requireCtx: vi.fn() }))
vi.mock('@/core/infra/db', () => ({ prisma: {} }))

/**
 * 자산 등록 · 수정 api 의 오류 문구(리뷰 R-65 카 · 다). 칸 이름은 화면의 말이고 영문 키는 나오지 않는다. 겹친 자산은 409 본문에
 * 그 자산의 id · 자산번호를 싣는다 — 화면이 "기존 자산으로 이동" 링크를 만든다.
 */

const blank = {
  name: '개발용 노트북', serial: null, classId: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function messageOf(input: unknown): Promise<{ status: number; message: string }> {
  const r = AssetInput.safeParse(input)
  if (r.success) throw new Error('거르지 못했다')
  const res = toResponse(r.error)
  return { status: res.status, message: ((await res.json()) as { message: string }).message }
}

describe('자산 입력 거름 — 칸 이름은 화면의 말 (R-65 카)', () => {
  it('121자 시리얼은 400 이고, 문구에 영문 키 `serial` 이 없다', async () => {
    const r = await messageOf({ ...blank, serial: 'S'.repeat(121) })
    expect(r.status).toBe(400)
    expect(r.message).toBe('시리얼 칸은 120자까지 입력하십시오.')
    expect(r.message).not.toMatch(/serial/i)
  })

  it('121자 모델도 화면의 말로 몇 자까지인지 말한다', async () => {
    const r = await messageOf({ ...blank, model: 'M'.repeat(121) })
    expect(r).toEqual({ status: 400, message: '모델 칸은 120자까지 입력하십시오.' })
  })

  it('빈 이름은 "채워야 합니다"', async () => {
    expect((await messageOf({ ...blank, name: '   ' })).message).toBe('이름 칸을 채워야 합니다.')
  })

  it('표에 없는 칸이면 칸 이름 없이 말한다 — 영문 키를 내보내지 않는다', async () => {
    const r = await messageOf({ ...blank, attrs: 'x' })
    expect(r.message).not.toMatch(/[a-z]{3,}/i)
    expect(r.message).toMatch(/[가-힣]/)
  })
})

describe('겹친 자산 — 409 본문 (R-65 다)', () => {
  it('문장과 함께 그 자산의 칸 · id · 자산번호만 싣는다', async () => {
    const res = toResponse(new DuplicateAsset('시리얼 SN-1 은 이미 NB-2026-0001 에 등록되어 있습니다.', {
      field: 'serial', id: '00000000-0000-4000-8000-000000000001', assetNo: 'NB-2026-0001',
    }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      message: '시리얼 SN-1 은 이미 NB-2026-0001 에 등록되어 있습니다.',
      duplicate: { field: 'serial', id: '00000000-0000-4000-8000-000000000001', assetNo: 'NB-2026-0001' },
    })
  })
})
