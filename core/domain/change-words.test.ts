import { describe, expect, it } from 'vitest'
import { UNKNOWN_CHANGE_WORD, changeEntityChoices, changeEntityWord, changeTypeWord } from './change-words'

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

  it('대상 종류 버튼은 기록이 있는 종류만 · 많은 순 · 고른 0건 종류는 남는다(리뷰 59)', () => {
    const by = { person: 3, classification: 9, org: 3, attr_def: 0, mystery: 5 }
    const choices = changeEntityChoices(by, [])
    // 기록이 없는 종류(attr_def 0 · 아예 없는 app_setting)는 버튼이 없고, 표에 없는 종류(mystery)도 버튼이 되지 않는다
    expect(choices).toEqual([
      { value: 'classification', label: '분류', count: 9 },
      { value: 'org', label: '조직', count: 3 },
      { value: 'person', label: '임직원', count: 3 },
    ])
    // 고른 종류는 0건이어도 남는다
    expect(changeEntityChoices(by, ['app_setting']).map((c) => [c.value, c.count])).toContainEqual(['app_setting', 0])
    // 물려받은 속성 이름은 건수로 읽지 않는다
    expect(changeEntityChoices(Object.create({ person: 7 }) as Record<string, number>, [])).toEqual([])
  })
})
