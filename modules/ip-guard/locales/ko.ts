import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  // ── IP 제한 ────────────────────────────────────────
  ipTitle: 'IP 제한',
  ipScope: (supers: number, listed: number) =>
    `제한 대상 — 최고 관리자 ${supers}명 · 지정 대상 ${listed}명 (최고 관리자 설정 › 사용자별 권한에서 지정)`,
  ipScopeHelp: '제한 대상이 아닌 임직원은 어디서든 접속합니다.',
  ipReadOnly: '허용 IP 를 추가하고 차단을 해제할 수 있습니다. 켜기 · 끄기와 허용 IP 고치기 · 지우기는 최고 관리자만 합니다.',
  ipHelp: '허용 목록 밖에서 제한 대상 계정으로 로그인하거나 접속하면 막힙니다. 켜거나 목록을 고치면 15분 안에 확인해야 하고, 확인하지 않으면 저절로 꺼집니다 — 잘못 설정해 스스로 잠기는 사고를 막는 장치입니다.',
  ipState: { OFF: '꺼짐', PENDING: '확인 대기', ON: '켜짐' },
  ipTurnOn: 'IP 제한 켜기',
  ipTurnOff: 'IP 제한 끄기',
  ipConfirm: '접속 확인 — 이대로 유지',
  ipPending: (until: string) => `${until} 까지 확인하지 않으면 IP 제한이 저절로 꺼집니다.`,
  ipPendingHelp: '이 버튼을 누를 수 있다는 것이 지금 접속이 살아 있다는 증거입니다.',
  ipConfirmedAt: (at: string) => `${at} 확인`,
  ipCurrent: (ip: string) => `지금 접속한 IP: ${ip}`,
  ipCurrentUnknown: '지금 접속한 IP 를 알 수 없습니다. nginx 가 X-Real-IP 를 넘기지 않으면 IP 제한을 켤 수 없습니다.',
  ipCurrentOutside: '지금 접속한 IP 가 목록에 없습니다. 켜기 전에 먼저 추가하십시오.',
  ipColCidr: '주소·대역',
  ipColNote: '메모',
  ipColBy: '추가한 사람',
  ipColAt: '추가한 시각',
  ipNotePlaceholder: '예: 본사 사무실',
  ipEmpty: '허용 목록이 비어 있습니다. 지금 접속한 IP 가 미리 채워져 있으니 추가부터 하십시오.',
  ipRecover: '회선이 바뀌어 모두 잠겼으면 서버에 SSH 로 들어가 npm run ip-allowlist:disable 로 끕니다.',
  // 세션 정책 — 표시만(07-permissions "세션 정책", 단계 U-6a). 값은 core/domain/auth/session.ts 에서 만든다
  sessionTitle: '세션 정책',
  sessionHelp: '로그인한 뒤 8시간이 지나거나 30분 동안 아무것도 하지 않으면 다시 로그인해야 합니다. 이 값은 이 화면에서 바꿀 수 없습니다.',

  // ── 로그인 이력 ──────────────────────────────────────
  logTitle: '로그인 이력',
  logHelp: '로그인 성공 및 실패 내역을 기록합니다. 허용되지 않은 IP에서의 접속 시도도 함께 기록됩니다.',
  logColAt: '시각',
  // 시안 Ex11 의 열 이름(03-decisions 13-42) — 등록된 계정은 "이름 · 이메일", 아니면 가린 아이디
  logColAccount: '로그인 아이디',
  logColIp: '출처 IP',
  logColResult: '결과',
  logColDevice: '기기',
  logResult: { SUCCESS: '성공', FAIL: '실패', BLOCKED: '거부' },
  logReason: {
    INVALID_EMAIL_OR_PASSWORD: '이메일 또는 비밀번호 틀림',
    IP_NOT_ALLOWED: '허용 목록 밖 최고 관리자',
    IP_BLOCKED: '차단된 IP',
  } as Record<string, string>,
  logNewDevice: '새 기기',
  logEmpty: '아직 로그인 기록이 없습니다. 누군가 로그인하면 여기에 쌓입니다.',
  logFilterLabel: '결과 필터',
  // IP 필터(03-decisions 13-163 · 리뷰 R-69) — 결과 버튼 줄 오른쪽의 꼬리표 "IP <주소> · 필터 해제"
  logIpTag: (ip: string) => `IP ${ip}`,
  // 결과 꼬리표 · 버튼 · 카드(06-glossary "로그인 이력의 결과 꼬리표", 03-decisions 13-41 · 13-42)
  logTag: {
    SUCCESS: '성공', WRONG_PASSWORD: '비밀번호 틀림', UNKNOWN_ID: '없는 아이디',
    IP_NOT_ALLOWED: '허용되지 않은 IP', ACCOUNT_LOCKED: '잠긴 계정', BLOCKED: '거부',
  },
  logFilterName: { SUCCESS: '성공', FAIL: '비밀번호 틀림', IP_NOT_ALLOWED: '허용되지 않은 IP', ACCOUNT_LOCKED: '잠김' },
  logCardName: {
    SUCCESS: '성공 · 최근 7일', FAIL: '비밀번호 틀림 · 최근 7일',
    IP_NOT_ALLOWED: '허용되지 않은 IP · 최근 7일', ACCOUNT_LOCKED: '잠긴 계정 · 최근 7일',
  },
  logCardsLabel: '최근 7일 로그인 시도',
  logNote: '등록된 사용자는 이름과 이메일로 표시합니다. 등록되지 않은 아이디는 일부를 가려서 표시하며, 1년이 지나면 삭제됩니다.',
  logExportLink: '내보내기',
  logLimitNote: (shown: number) => `최근 ${shown}건을 보입니다.`,
  logExportPeriod: '로그인 이력을 내보내려면 기간의 시작일과 끝일이 모두 있어야 합니다.',

  // ── 자동 차단 ──────────────────────────────────────
  blockTitle: '자동 차단',
  blockHelp: '같은 IP 에서 1초에 로그인이 3번 이상 오면 그 IP 를 막습니다. 계정은 막지 않고, 허용 목록에 넣은 IP 는 막지 않습니다. 저절로 풀리지 않습니다.',
  blockColIp: 'IP',
  blockColReason: '사유',
  blockColTarget: '겨눈 계정',
  blockColAt: '차단 시각',
  blockColReleased: '해제',
  blockPermanent: '영구',
  blockRelease: '차단 해제',
  blockEscalate: '영구 차단으로 올리기',
  blockEmpty: '막혀 있는 IP 가 없습니다.',
  blockReleasedTitle: '해제된 차단',
  blockReleasedBy: (by: string | null, at: string) => `${at} ${by ?? '알 수 없음'} 해제`,
  // 차단 줄마다 — 로그인 이력 `?ip=` 로 간다. 로그인 이력 조회 권한이 있을 때만(03-decisions 13-163)
  blockSeeLog: '로그인 이력 보기',
  blockNat: '사무실이 공인 IP 하나를 나눠 쓰면 사무실 전체가 함께 막힙니다. 이 화면에 못 들어오면 서버에서 npm run ip-block:release -- <IP> 로 풉니다.',
  // ── 로그 점검(03-flows 25, 03-decisions 13-241, 리뷰 R-177) — 로그인 이력 상단 한 줄. 창의 말은 core 의 common(정기 점검 탭과 같은 창)
  reviewTitle: '로그인 이력 · 변경 이력 점검',
  reviewMonth: (n: number) => `${n}월분 점검`,
  reviewOpen: '점검 기록 남기기',
  reviewDialogTitle: (n: number) => `${n}월분 점검 기록`,
}
