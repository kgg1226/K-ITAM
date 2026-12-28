import { describe, expect, it } from 'vitest'
import { NOTIFY_KINDS, isNotifyKind, pickReceivers, slackKindsOf, messengerTestText, messengerText } from './kinds'
import { canReceive } from '../auth/policy'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'

describe('알림 종류(03-flows 17)', () => {
  it('앱이 만드는 알림은 19종이다 — 단계 U-5 에서 할당·해제 요청 · 관리 책임자 처리 내역 · 관리 책임 이관 요청을, 리뷰 R-46 에서 의견 셋을, 리뷰 R-263 에서 이상 행위 셋을 더했다', () => {
    expect(NOTIFY_KINDS).toHaveLength(19)
    expect(new Set(NOTIFY_KINDS).size).toBe(19)
  })

  it('목록 밖의 종류는 종류가 아니다', () => {
    expect(isNotifyKind('LOST_REPORTED')).toBe(true)
    expect(isNotifyKind('TEST')).toBe(false)
    expect(isNotifyKind(undefined)).toBe(false)
  })

  it('좌석 종류가 없다 — "좌석 한도 도달" · 좌석 초과는 알림으로 보내지 않는다(03-decisions 13-65 · 13-87, 리뷰 R-48)', () => {
    // 좌석은 넘겨 할당하려 할 때 화면이 묻는 것으로 끝난다. 알림 종류를 더하려면 13-87 을 먼저 고친다
    expect(NOTIFY_KINDS.filter((k) => /SEAT/i.test(k))).toEqual([])
    for (const k of ['SEAT_FULL', 'SEAT_LIMIT', 'SEAT_OVER']) expect(isNotifyKind(k)).toBe(false)
    // 설정에 그런 값이 남아 있어도 읽을 때 버려진다 — 정리할 마이그레이션이 필요 없다
    expect(slackKindsOf({ slack: ['SEAT_FULL', 'LOST_REPORTED'] })).toEqual(['LOST_REPORTED'])
  })
})

describe('메신저로도 보낼 종류 — 설정 값에서 읽는다(5-2)', () => {
  it('slack 목록을 읽고, 모르는 종류는 뺀다', () => {
    expect(slackKindsOf({ slack: ['LOST_REPORTED', 'NOPE', 'NEW_DEVICE'] })).toEqual(['LOST_REPORTED', 'NEW_DEVICE'])
  })

  it('모양이 틀리면 아무것도 보내지 않는다 — 기본값을 여기서 다시 지어내지 않는다', () => {
    expect(slackKindsOf({})).toEqual([])
    expect(slackKindsOf(null)).toEqual([])
    expect(slackKindsOf({ slack: 'LOST_REPORTED' })).toEqual([])
  })
})

describe('메신저로 가는 글 — 종류 · 건수 · 알림함 주소만(5-2)', () => {
  it('세 가지만 담는다', () => {
    expect(messengerText('분실 신고', 2, 'https://ledger.example/ko/notifications')).toBe(
      '[K-ITAM] 분실 신고 2건 — 알림함에서 확인하십시오: https://ledger.example/ko/notifications',
    )
  })

  it('제목과 본문을 받는 자리가 아예 없다', () => {
    // 인자가 셋뿐이다 — 알림의 제목(자산 이름)·본문(IP·이름)을 넘길 길이 없다.
    expect(messengerText.length).toBe(3)
  })
})

describe('받을 수 있는 사람 — 볼 권한이 있는 사람만(E-3, 2026-11-23 부터 권한 항목으로)', () => {
  it('아무 권한도 없는 일반 임직원은 어떤 알림도 받지 않는다', () => {
    for (const k of NOTIFY_KINDS) expect(canReceive(asUser('u'), k), k).toBe(false)
  })

  it('최고 관리자는 받는 계정으로 고를 수 있는 모든 종류를 받을 수 있다 — 지정된 사람 · 적은 사람에게만 가는 종류는 아무도 고르지 않는다', () => {
    // 이관 요청은 지정된 사람, 의견 처리는 의견을 적은 로그인 계정에게만 간다(03-decisions 8-3 · 13-113)
    for (const k of NOTIFY_KINDS) expect(canReceive(asSuper('u'), k), k).toBe(k !== 'MANAGER_TRANSFER' && k !== 'FEEDBACK_STATUS')
  })

  it('자산 담당자 기본값은 옛 ADMIN 과 같은 종류를 받는다 — IP 자동 차단 · 새 기기 로그인 · 보유기간 경과만 못 받는다', () => {
    const operatorOnly = NOTIFY_KINDS.filter((k) => !canReceive(asCtx('u', ASSET_MANAGER), k))
    // 관리 책임자 처리 내역은 최고 관리자 전원, 이관 요청은 지정된 사람만 받는다(03-flows 17 — 단계 U-5).
    // 의견 알림 셋은 최고 관리자 · 최고 관리자 전원 · 적은 사람이다(03-decisions 13-112 · 13-113, 리뷰 R-46)
    expect(operatorOnly).toEqual([
      'IP_BLOCKED', 'NEW_DEVICE', 'PERSON_RETENTION', 'MANAGER_ACTION', 'MANAGER_TRANSFER', 'FEEDBACK_NEW', 'FEEDBACK_SECURITY', 'FEEDBACK_STATUS',
      'PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY',
    ])
  })
})

describe('대신 받음(03-flows 17, 05-questions U6-1)', () => {
  it('받을 사람이 없으면 NO_RECEIVER', () => {
    expect(pickReceivers([], new Set())).toEqual({ users: [], fallback: 'NO_RECEIVER' })
  })
  it('한 사람이라도 켜 두었으면 그 사람만 받는다', () => {
    expect(pickReceivers(['a', 'b'], new Set(['a']))).toEqual({ users: ['b'], fallback: 'NONE' })
  })
  it('받을 사람 전원이 껐으면 ALL_MUTED — 부른 쪽이 최고 관리자에게 보낸다', () => {
    expect(pickReceivers(['a', 'b'], new Set(['a', 'b']))).toEqual({ users: [], fallback: 'ALL_MUTED' })
  })
})

describe('메신저 테스트 글(03-flows 17, 단계 U-6 완료 조건)', () => {
  it('이름 · 이메일 · IP 가 없다 — 고정 문구와 알림함 주소만', () => {
    const text = messengerTestText('https://ledger.example/ko/notifications')
    expect(text).toBe('[K-ITAM] 메신저 연결 테스트 — 알림함에서 확인하십시오: https://ledger.example/ko/notifications')
    expect(text).not.toMatch(/@/)
    expect(text.replace('https://ledger.example/ko/notifications', '')).not.toMatch(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/)
    // 받는 자리가 주소 하나뿐이다 — 누른 사람의 정보를 넘길 길이 없다
    expect(messengerTestText.length).toBe(1)
  })
})
