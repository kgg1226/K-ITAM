import { describe, expect, it } from 'vitest'
import { importFlowText as t } from '@/core/locales/ko'

// 가져오기 적용 버튼 글(screens/integrity "가져오기 공통", 리뷰 R-321) — 빼는 행이 있으면 앞에 적고, 0 인 항목은 생략한다. 단위는 "행"
describe('importFlowText.apply', () => {
  it('오류가 없으면 적용할 수만', () => {
    expect(t.apply([{ label: '오류', n: 0 }], 6, '명')).toBe('6명 적용')
  })
  it('오류가 있으면 "오류 n행을 빼고"', () => {
    expect(t.apply([{ label: '오류', n: 60 }], 2, '건')).toBe('오류 60행을 빼고 2건 적용')
  })
  it('자산은 충돌 · 오류 순서, 0 인 항목은 생략', () => {
    expect(t.apply([{ label: '충돌', n: 1 }, { label: '오류', n: 2 }], 3, '건')).toBe('충돌 1행 · 오류 2행을 빼고 3건 적용')
    expect(t.apply([{ label: '충돌', n: 1 }, { label: '오류', n: 0 }], 3, '건')).toBe('충돌 1행을 빼고 3건 적용')
    expect(t.apply([{ label: '충돌', n: 0 }, { label: '오류', n: 0 }], 3, '건')).toBe('3건 적용')
  })
  it('목록 상한을 넘는 행 수', () => {
    expect(t.more(10)).toBe('외 10건')
  })
  it('단계 이름은 다섯 종류가 같다', () => {
    expect(t.steps).toEqual(['예시 파일 다운로드', '파일 업로드', '미리보기', '적용'])
  })
})
