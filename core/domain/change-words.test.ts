import { describe, expect, it } from 'vitest'
import {
  UNKNOWN_CHANGE_WORD, assetEventWork, changeEntityChoices, changeEntityWord, changeFieldWord, changeTypeDetail, changeTypeWord,
  changeWorkGroup,
} from './change-words'

describe('변경 이력의 작업명 · 대상 종류의 말(step-U U-12g)', () => {
  it('이벤트 · 대상을 화면의 말로 바꾼다 — 작업명은 열 가지, 만들기 · 고치기 · 지우기는 생성 · 수정 · 삭제(13-70 · 13-100)', () => {
    expect(changeTypeWord('CLASS_CREATE')).toBe('생성')
    expect(changeTypeWord('SETTING_UPDATE')).toBe('수정')
    expect(changeTypeWord('ACCOUNT_RELEASE')).toBe('해제')
    // 고유한 말은 작업명이 아니라 "내용" 앞에 붙는다
    expect([changeTypeWord('PERSON_LEFT'), changeTypeDetail('PERSON_LEFT')]).toEqual(['수정', '퇴사 처리'])
    expect([changeTypeWord('CONTRACT_TERMINATE'), changeTypeDetail('CONTRACT_TERMINATE')]).toEqual(['해제', '해지'])
    expect([changeTypeWord('BLOCK_RELEASE'), changeTypeDetail('BLOCK_RELEASE')]).toEqual(['로그인', '차단 해제'])
    expect(changeTypeDetail('SETTING_UPDATE')).toBeNull()
    expect(changeEntityWord('software_account')).toBe('계정')
    expect(changeEntityWord('classification')).toBe('분류')
  })

  it('꼬리표 묶음 다섯 — 생성 · 수정 · 할당 · 회수 · 이동 · 삭제 · 폐기 · 해제 · 시스템 · 로그인, 모르는 말은 그 밖', () => {
    expect(['생성', '수정', '할당', '회수', '이동', '삭제', '폐기', '해제', '시스템', '로그인', '기타'].map(changeWorkGroup)).toEqual([
      'make', 'change', 'move', 'move', 'move', 'remove', 'remove', 'remove', 'other', 'other', 'other',
    ])
  })

  it('자산 이력 — 같은 열 가지(13-101), 모르는 종류는 수정', () => {
    expect(assetEventWork('RETURN')).toEqual({ work: '회수', detail: '회수 접수' })
    expect(assetEventWork('REGISTER')).toEqual({ work: '생성', detail: null })
    expect(assetEventWork('DISPOSE')).toEqual({ work: '폐기', detail: null })
    expect(assetEventWork('MANAGER_CHANGE')).toEqual({ work: '이동', detail: '관리 책임자 변경' })
    expect(assetEventWork('MYSTERY')).toEqual({ work: '수정', detail: null })
  })

  it('항목 이름 — 속성 정의의 key · type 은 키 · 타입, 다른 대상의 type 은 종류(리뷰 R-44)', () => {
    expect([changeFieldWord('key', 'attr_def'), changeFieldWord('type', 'attr_def')]).toEqual(['키', '타입'])
    expect([changeFieldWord('type', 'software'), changeFieldWord('type')]).toEqual(['종류', '종류'])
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
