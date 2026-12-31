import { common } from '@/core/locales/ko'

export const ko = {
  // 업무 안내의 단계 이름(flows/core-common 49 · 리뷰 R-343)
  lossTaskStep: { report: '사고 신고', judge: '사고 판정' },
  ...common,

  // 보안 사고 탭(03-flows 8, 03-decisions 13-286 · 리뷰 R-240). 화면 글은 13-247 대로 — 머리 설명 문장을 두지 않는다
  lossTitle: '보안 사고',
  lossAwaiting: '판정을 기다리는 사고',
  lossAwaitingEmpty: '판정을 기다리는 사고가 없습니다.',
  lossLostTitle: '분실로 확정한 자산',
  lossLostEmpty: '분실로 확정한 자산이 없습니다.',
  lossRecent: '최근 처리',
  lossColKind: '종류',
  lossColAsset: '자산',
  lossColCause: '경위',
  lossColActions: '판정',
  lossReason: '사유',
  // 판정 버튼 — 꼴과 순서는 종류와 상관없이 같다(확정이 주 버튼, 종결이 보조 버튼)
  lossConfirm: '분실 확정',
  lossDismiss: '종결 — 분실 아님',
  incidentDone: '조치 완료',
  incidentDismiss: '종결 — 사고 아님',
  lossRecover: '되찾음',
  lossHighC: '기밀성 3',
  lossAuditCause: '실사 미확인 — 유예가 지남',
  /** 분실 외 종류의 판정 대기 칩 — 분실은 "분실 의심 · 조사 중"(상태 말) */
  incidentAwaiting: '판정 대기',
  lossEvent: {
    LOST_REPORT: '신고',
    AUDIT_ESCALATE: '실사 승격',
    LOST_CONFIRM: '확정',
    LOST_DISMISS: '종결',
  } as Record<string, string>,
  lossSystem: '시스템',

  // 머리 아래 값 줄 — 올해 종류별 신고 건수(0 인 종류는 뺌)
  yearLine: (year: string) => `${year}년`,
  yearNone: '신고 없음',
  yearTitle: '올해(한국 날짜) 들어온 신고와 실사 승격의 수입니다.',
  kindAll: '전체',

  /** 확인 항목(03-flows 8 "확인 항목") — 판정 대기 표의 행마다 접힌 목록. 상태를 저장하지 않는다 */
  checksTitle: (n: number) => `확인 항목 ${n}`,
  checklist: {
    LOSS: [
      '사용자에게 마지막으로 쓴 곳과 시각을 확인한다',
      '그 기기에서 쓰던 계정의 비밀번호를 변경하고 세션을 끊게 한다',
      '원격 잠금·초기화가 되면 실행한다 (MDM 을 연동하기 전에는 수동)',
      '기기에 개인정보·기밀이 있었는지 본다 — 기밀성 등급이 높을수록 먼저. 유출이면 법정 기한 안에 통지·신고한다',
      '필요하면 경찰 신고와 보험 처리를 한다',
    ],
    MALWARE: [
      '기기를 네트워크에서 분리한다',
      '기기를 초기화하거나 치료한다',
      '사용자 계정의 비밀번호를 변경한다',
    ],
    LEAK: [
      '유출 범위(어떤 정보 · 누구에게)를 확인한다',
      '관련 계정의 비밀번호를 변경한다',
      '개인정보가 포함되었는지 확인한다 — 포함이면 법정 기한 안에 통지·신고한다',
    ],
    CARRY: [
      '반출한 사람을 확인한다',
      '기기를 회수한다',
      '반출입 기록을 바로잡는다',
    ],
    OTHER: [
      '조치 내용을 사유에 입력한다',
    ],
  } as Record<string, string[]>,

  // 사고 대응 모의훈련(03-flows 8 "훈련 신고의 자리와 규칙" · 리뷰 R-289, 기준 그림 incident-drill-1222)
  drill: {
    tag: '훈련',
    start: '훈련 신고',
    check: '훈련',
    checkTitle: '실제 사고가 아닌 모의훈련입니다',
    fixedTitle: '자산 없이 시작한 신고는 훈련만 가능',
    asset: '자산',
    assetEmpty: '자산 선택',
    assetSearch: '자산 검색',
    noAsset: '자산 없음',
    checks: (n: number, m: number) => `확인 항목 ${n} / ${m}`,
    judgedAlready: '이미 판정한 훈련입니다.',
    // 훈련 ↔ 실제 변경(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤) — 메뉴 이름이 창 제목이다
    toReal: '실제 사고로 변경',
    toDrill: '훈련으로 변경',
    toRealNoAsset: '자산을 선택한 신고만 실제 사고로 변경할 수 있습니다',
    toRealBusy: '이 자산에는 판정을 기다리는 다른 신고가 있습니다.',
    toDrillNotReport: '판정 전 신고만 훈련으로 변경할 수 있습니다.',
    assetReverted: '자산 상태 복원',
    switchReason: '사유',
    switchReasonOptional: '사유(선택)',
    switchSubmit: '변경',
    switchCancel: '취소',
    /** 판정 결과(06-glossary IncidentDrillResult) — 변경 이력의 값 말과 같다 */
    result: { CONFIRMED: '확정', DISMISSED: '종결' } as Record<string, string>,
  },

  reportTitle: '보안 사고 신고',
  reportKind: '종류',
  reportReason: '언제, 어디서, 무슨 일이 있었는지',
  reportSubmit: '신고',
  reportCancel: '돌아가기',
  // 대시보드 "오늘 할 일" 카드(screens.md "대시보드") — 분실 외 종류도 함께 센다(13-286 ②)
  lossTodayLabel: '판정 대기',
  lossTodayNotStarted: (n: number) => `조사 시작 전 ${n}`,
  // 알림 글(03-flows 17 `LOST_REPORTED`) — 종류 이름을 앞에
  notifyTitle: (kind: string, asset: string) => `${kind} 신고 — ${asset}`,
  notifyBody: (kind: string, asset: string, note: string) =>
    `${kind} 신고가 들어왔습니다 — ${asset}. 사유: ${note}\n보안 사고 화면에서 확인 항목을 보고 판정하십시오.`,

  // 조치 필요 탭(03-flows 46, 03-decisions 13-325 · 리뷰 R-277, 기준 그림 violation-action-1222 1안). 머리 설명 문장을 두지 않는다(13-247)
  violationKind: {
    ENDPOINT: 'PC 보안 미준수', CARRY_OVERDUE: '반입 예정일 지남', LOAN_OVERDUE: '매체 반납 지남', PLEDGE_TRAINING: '서약 · 교육 미이수',
  } as Record<string, string>,
  violationAction: { NOTICE: '안내', EXPLAINED: '소명 받음', HR_NOTIFIED: '인사 통보', NOT_APPLICABLE: '해당 없음' } as Record<string, string>,
  violation: {
    title: '조치 필요',
    open: '조치 필요',
    empty: '조치할 위반이 없습니다.',
    recent: '최근 처리',
    colKind: '종류', colTarget: '대상', colDetected: '탐지일', colDays: '경과', colAction: '조치', colClosed: '처리',
    days: (n: number) => `${n}일`,
    none: '없음',
    reason: { pledge: '서약 없음', training: '교육 1년 지남' } as Record<string, string>,
    closed: { RESOLVED: '해소', NOT_APPLICABLE: '해당 없음' } as Record<string, string>,
    record: '조치 기록',
    dialogTitle: (kind: string, target: string) => `${kind} · ${target}`,
    fieldAction: '조치', fieldOn: '날짜', fieldMemo: '메모',
    save: '저장',
    cancel: '취소',
    failed: '저장하지 못했습니다.',
    closedAlready: '이미 풀린 위반입니다.',
    problem: {
      action: '조치를 선택해야 합니다.',
      shape: '날짜 형식이 맞지 않습니다.',
      early: '탐지일보다 앞선 날짜는 입력할 수 없습니다.',
      future: '미래 날짜는 입력할 수 없습니다.',
      memo: '해당 없음은 사유를 입력해야 합니다.',
      tooLong: '메모는 200자까지입니다.',
    } as Record<string, string>,
    /** 기준 일수 — 표 머리 숫자의 title */
    daysTitle: (n: number) => `탐지 뒤 ${n}일 넘게 풀리지 않은 위반입니다.`,
    /** 구역 이름 "조치 필요" 와 겹쳐 이름을 변경(13-376 ③) — 누르면 지금처럼 조치 필요 탭 */
    todayLabel: '분실 조치',
    todaySub: (n: number) => `${n}일 넘게 풀리지 않은 위반`,
  },
}
