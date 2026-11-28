import { describe, expect, it } from 'vitest'
import { UNKNOWN_CHANGE_WORD, changeEntityWord, changeTypeWord } from './change-words'

describe('변경 이력의 작업명 · 대상 종류의 말(step-U U-12g)', () => {
  it('이벤트 · 대상을 화면의 말로 바꾼다 — 만들기 · 고치기 · 지우기는 생성 · 편집 · 삭제', () => {
    expect(changeTypeWord('CLASS_CREATE')).toBe('생성')
    expect(changeTypeWord('SETTING_UPDATE')).toBe('편집')
    expect(changeTypeWord('ACCOUNT_RELEASE')).toBe('해제')
    expect(changeTypeWord('PERSON_LEFT')).toBe('퇴사 처리')
    expect(changeEntityWord('software_account')).toBe('계정')
    expect(changeEntityWord('classification')).toBe('분류')
  })

  it('목록에 없는 값은 영문을 보이지 않고 "기타" — 물려받은 속성 이름도 값으로 보지 않는다', () => {
    expect(changeTypeWord('MYSTERY_DO')).toBe(UNKNOWN_CHANGE_WORD)
    expect(changeTypeWord('toString')).toBe(UNKNOWN_CHANGE_WORD)
    expect(changeEntityWord('__proto__')).toBe(UNKNOWN_CHANGE_WORD)
  })
})
