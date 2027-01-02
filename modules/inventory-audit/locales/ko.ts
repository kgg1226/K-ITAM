import { common, endpointText } from '@/core/locales/ko'
import { daysLeftText } from '@/core/domain/day'

export const ko = {
  ...common,

  auditTitle: '실사',
  auditHelp: '자산을 눈으로 확인합니다. 마감할 때 확인하지 못한 자산은 실사 미확인이 되고, 1개월 안에 확인하지 못하면 조사 대상으로 넘어갑니다. 자동으로 분실 확정하지 않습니다.',
  auditNoRound: '열린 실사 회차가 없습니다. 회차를 열면 폐기 · 분실 자산을 제외한 모든 자산이 대상 목록에 올라옵니다.',
  auditName: '회차 이름',
  auditNameDefault: (year: string) => `${year} 연간 실사`,
  auditOpen: '회차 열기',
  auditClose: '회차 마감',
  // 마지막 줄 — 미확인이 있으면 정기 점검 "자산 실사" 는 자동 완료되지 않는다(13-385 ③ · 리뷰 R-317)
  auditCloseConfirm: (n: number) => `확인하지 못한 자산 ${n}대가 실사 미확인이 되고 1개월 유예가 시작됩니다. 마감할까요?\n미확인 ${n}대 · 정기 점검은 직접 기록`,
  auditProgress: (checked: number, total: number) => `${total}대 중 ${checked}대 확인`,
  /** 열린 회차의 확인 건수 — 자동으로 확인한 자산이 0대이면 괄호를 그리지 않는다(screens/inventory-audit "자동 확인", 리뷰 R-435) */
  auditProgressAuto: (checked: number, total: number, auto: number) => `${total}대 중 ${checked}대 확인${auto > 0 ? `(자동 ${auto}대)` : ''}`,
  /** 자동으로 확인한 줄의 회색 태그와 title "Intune · 마지막 접속 2027/01/01" */
  auditAutoTag: '자동',
  auditAutoTitle: (provider: string, day: string) => `${endpointText.providerShort[provider] ?? provider} · 마지막 접속 ${day}`,
  // 회차를 시작한 뒤 폐기 · 분실 확정해 건수에서 뺀 자산(분실은 13-461 · 리뷰 R-428) — 숫자의 title 로만(screens/inventory-audit, 13-428 · 리뷰 R-385)
  auditExcluded: (disposed: number, lost: number) =>
    `회차 시작 뒤 ${[disposed > 0 ? `폐기 ${disposed}대` : '', lost > 0 ? `분실 확정 ${lost}대` : ''].filter(Boolean).join(' · ')} 제외`,
  // 판정이 끝난 조사 대상(13-428) — 보안 사고 화면의 판정 이름과 같은 말
  auditVerdict: { LOST: '분실 확정', CLOSED: '종결' } as Record<'LOST' | 'CLOSED', string>,
  auditCheck: '확인',
  // 실사 표의 열(리뷰 R-80 가) — 자산번호를 제 칸으로 떼어 정한 폭, 이름은 말줄임. 분류 화면 자산 표(R-77 나)와 같은 말
  auditColNo: '자산번호',
  auditColAsset: '이름',
  auditColStatus: '확인',
  // "자산번호로 확인"(03-flows 9, 13-180) — 결과는 칸 아래 한 줄. 대상이 아니면 없는 번호 · 폐기 · 회차 밖을 가르지 않는다
  auditNoLabel: '자산번호',
  auditNoHelp: '자산번호를 치거나 바코드로 읽고 Enter 를 누르면 확인합니다.',
  auditNoChecked: (no: string, name: string, hhmm: string) => `✔ ${no} ${name} · 확인함 ${hhmm}`,
  auditNoAlready: (no: string, name: string) => `${no} ${name} · 이미 확인함`,
  auditNoNotTarget: (no: string) => `${no} · 이 회차의 대상이 아닙니다`,
  auditOnlyPending: '아직 확인하지 않은 것만',
  auditGraceLeft: (n: number) => (n > 0 ? `유예 ${n}일 남음` : '유예 끝 — 다음 03:00 에 조사 대상'),
  auditPast: '지난 회차',
  /** 지난 회차의 미확인 · 조사 대상이 50대를 넘을 때(screens/inventory-audit "페이지 나눔") */
  auditPastAll: (n: number) => `전체 ${n}대 보기`,
  auditPastHead: (name: string) => `${name} · 미확인`,
  auditPastClose: '닫기',
  auditPastLine: (missing: number, escalated: number) => `미확인 ${missing}대 · 조사 대상 ${escalated}대`,
  auditToIncidents: '보안 사고에서 판정',
  auditShared: '공용 계정 접근 가능자도 함께 확인합니다',
  auditSharedLink: '공용 계정 화면으로',
  auditDone: '모든 자산을 확인했습니다. 마감하면 미확인 없이 닫힙니다.',
  // 대시보드 "오늘 할 일" 카드(screens.md "대시보드", 단계 U-7)
  auditTodayLabel: '실사 미확인',
  // 남은 날은 사건의 말을 앞에(03-decisions 13-104) — "가장 가까운 것 · 유예 마감 3일 전" · "… 오늘 유예 마감" · "… 유예 마감 2일 지남"
  auditTodayGrace: (days: number) => `가장 가까운 것 · ${daysLeftText(common.dayEvent.grace, days)}`,
  /** 유예 중인 자산이 없을 때도 보조 설명 한 줄은 둔다(03-decisions ⑩ S-16) */
  auditTodayNoGrace: '유예 중인 자산 없음',
}
