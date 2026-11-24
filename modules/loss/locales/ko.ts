import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  lossTitle: '분실 처리',
  lossHelp: '분실 신고와 실사에서 확인하지 못한 자산입니다. 체크리스트를 보고 확정하거나 종결합니다. 자동으로 확정하지 않습니다.',
  lossAwaiting: '판정을 기다리는 자산',
  lossAwaitingEmpty: '판정을 기다리는 자산이 없습니다. 자산 상세의 "분실 신고" 나 실사 마감 뒤 유예가 지나면 여기에 올라옵니다.',
  lossLostTitle: '분실로 확정한 자산',
  lossLostEmpty: '분실로 확정한 자산이 없습니다.',
  lossRecent: '최근 처리',
  lossColAsset: '자산',
  lossColCause: '경위',
  lossColActions: '판정',
  lossReason: '사유',
  lossReasonHelp: '무엇을 확인하고 어떻게 판단했는지 적습니다. 체크리스트에서 한 일을 함께 적습니다.',
  lossConfirm: '분실 확정',
  lossDismiss: '종결 — 분실 아님',
  lossRecover: '되찾음',
  lossHighC: '기밀성 3',
  lossAuditCause: '실사 미확인 — 유예가 지남',
  lossEvent: {
    LOST_REPORT: '신고',
    AUDIT_ESCALATE: '실사 승격',
    LOST_CONFIRM: '분실 확정',
    LOST_DISMISS: '종결',
  } as Record<string, string>,
  lossSystem: '시스템',

  checklistTitle: '체크리스트',
  checklist: [
    '사용자에게 마지막으로 쓴 곳과 시각을 확인한다',
    '그 기기에서 쓰던 계정의 비밀번호를 바꾸고 세션을 끊게 한다',
    '원격 잠금·초기화가 되면 실행한다 (MDM 을 붙이기 전에는 수동)',
    '기기에 개인정보·기밀이 있었는지 본다 — 기밀성 등급이 높을수록 먼저. 유출이면 법정 기한 안에 통지·신고한다',
    '필요하면 경찰 신고와 보험 처리를 한다',
  ],

  reportTitle: '분실 신고',
  reportHelp: '이 자산을 잃어버렸는지 한 번 더 확인합니다. 신고하면 관리자에게 알림이 가고, 관리자가 확인한 뒤 판정합니다.',
  reportReason: '언제, 어디서 마지막으로 봤는지',
  reportSubmit: '분실 신고',
  reportCancel: '돌아가기',
  // 대시보드 "오늘 할 일" 카드(screens.md "대시보드", 단계 U-7)
  lossTodayLabel: '분실 자산',
  lossTodayNotStarted: (n: number) => `조사 시작 전 ${n}`,
}
