// 의견 보내기 · 의견함의 화면 문구(screens "의견", 06-glossary "의견"). 격식 문서체.
import { common } from '@/core/locales/ko'
import type { FeedbackKind, FeedbackStatus } from '../rules'

export const ko = {
  // 업무 안내의 단계 이름(flows/core-common 49 · 리뷰 R-343)
  fbTaskStep: { feedback: '의견 보내기' },
  ...common,

  send: '의견 보내기',
  /** 이슈 칸이 비었을 때 "—" 의 읽는 이름(리뷰 R-248 — 화면 파일에서 옮김) */
  issueNone: '없음',
  dialogTitle: '의견 보내기',
  kindLabel: '구분',
  /** 칸 아래의 뜻 한 줄씩(13-75) */
  kindHelp: '버그 — 오류 · 깨짐 · 잘못된 값. 결함 — 기능이나 흐름이 업무에 맞지 않음. 보안 — 권한 없이 남의 정보가 보이는 것 같은 문제(공개되지 않고 관리자에게 바로 알림).',
  fieldTitle: '제목',
  happened: '현상',
  expected: '기대 결과',
  optional: '적지 않아도 됨',
  screen: '발생 화면',
  prefilled: '미리 채움',
  screenHelp: '창을 연 화면 주소가 미리 들어갑니다. 다른 화면 이야기면 수정하고, 특정 화면이 아니면 지웁니다.',
  /** × 단추의 이름 — 칸 이름(발생 화면)을 그대로 담는다(13-154) */
  clearScreen: '발생 화면 지우기',
  submit: '보내기',
  sending: '보내는 중…',
  sendFailed: '보내지 못했습니다. 잠시 뒤 다시 보내 주십시오.',
  close: '닫기',
  sent: (no: number) => `보냈습니다 — 의견 #${no}. 처리되면 알림함으로 알려 드립니다.`,

  inboxTitle: '의견함',
  inboxHelp: '최고 관리자만 봅니다. 상태를 변경하면 적은 사람의 알림함에 갑니다.',
  inboxAll: '전체',
  chipClosed: '닫힘',
  inboxFilterLabel: '상태 필터',
  colKind: '구분',
  colTitle: '제목',
  colWriter: '적은 사람',
  colGithub: 'GitHub',
  colDate: '날짜',
  inboxEmpty: '아직 들어온 의견이 없습니다.',
  inboxEmptyFiltered: '이 상태의 의견이 없습니다.',
  noIssue: '이슈 주소 없음',
  private: '비공개',
  noJob: '직무 없음',

  detailNo: (no: number) => `의견 #${no}`,
  writer: '적은 사람',
  writtenAt: '적은 때',
  noScreen: '특정 화면 아님',
  noExpected: '적지 않음',
  statusLabel: '상태',
  /** 단계 줄(13-374 ④ · 리뷰 R-306) — 색 설명 문단 대신 그림. 알림은 버튼 옆 한 줄 + title */
  stepsLabel: '처리 단계',
  nextStep: '다음 단계로',
  nextStepTitle: (to: string) => `${to} 단계로 저장합니다.`,
  lastStepTitle: '마지막 단계입니다. 다른 상태로 변경하려면 ⋯ 상태 직접 지정을 누르십시오.',
  reject: '반려',
  rejectSave: '반려 저장',
  rejectedTitle: '이미 반려한 의견입니다. 다른 상태로 변경하려면 ⋯ 상태 직접 지정을 누르십시오.',
  notifyLine: '적은 사람에게 알림 감',
  stepNotifyTitle: '상태를 변경하면 적은 사람의 알림함에 갑니다.',
  stepsMenu: '상태 메뉴',
  manualStatus: '상태 직접 지정',
  rejectReason: '반려 사유',
  rejectHelp: '적은 사람의 알림함에 이 사유가 갑니다. 200자까지.',
  changeSaved: '저장했습니다.',
  gitTitle: 'Git 작업',
  gitRegister: 'Git 작업으로 등록',
  gitHelp: '누르면 아래에 올라갈 내용을 먼저 보여 줍니다. 확인하면 GitHub 새 이슈 화면을 새 창으로 엽니다.',
  gitNoRepo: 'GitHub 저장소 설정(FEEDBACK_REPO)이 owner/name 형식이 아니어서 등록할 수 없습니다. 서버 설정 파일을 수정하거나 비워 기본 제보 저장소를 쓰십시오.',
  gitOff: '이 설치본은 제보를 보내지 않게 꺼 두었습니다(FEEDBACK_REPO=off). 보내려면 서버 설정에서 off 를 지우십시오.',
  /** 보안 의견 — 비공개 취약점 신고(13-129 · 리뷰 R-55) */
  securityReport: '비공개 취약점 신고로 등록',
  securityHelp: '제보 저장소의 비공개 신고 화면을 새 창으로 엽니다. 제목 · 본문은 미리 채우지 않습니다 — 신고 화면에 직접 적습니다. 사람 이름 · 이메일 · 자산번호 · 시리얼은 넣지 않습니다. 보안 의견은 공개 이슈로 등록하지 않습니다.',
  /** GitHub 로 넘어가기 전 안내 줄(13-146 · 13-154) — 갈 곳 · 로그인 · 계정 정보 · 올린 의견만 개발에 반영됨. 저장소는 설정값 그대로 */
  githubGuide: (repo: string) =>
    `github.com 의 K-ITAM 제보 저장소(${repo})가 새 창으로 열립니다. GitHub 계정으로 로그인해야 등록할 수 있으며, K-ITAM 은 GitHub 계정 정보를 받지 않습니다. 제보 저장소에 등록한 의견만 K-ITAM 개발에 반영됩니다.`,
  /** 미리보기 격리 안내(13-130 ①) — 막지 않는다 */
  isolationNote: '명령 · SQL · 코드처럼 보이는 글은 격리됩니다 — 증상을 말로 적어 주십시오',
  /** 비슷한 묶음(13-131 ③) */
  bundlesTitle: '비슷한 묶음',
  bundlesHelp: '같은 문제를 모으는 제보 저장소의 열린 묶음입니다. 선택하면 본문 끝에 "묶음: #번호" 가 붙어 그 묶음에 연결됩니다.',
  bundleNone: '묶음 없이 등록',
  bundleOpen: '열기',
  /** 묶음 현황(13-131 ② ⑤) — 고쳐졌으면 그 버전, 이 설치본이 그보다 낮으면 "업데이트하십시오" */
  bundleStatus: (b: { number: number; stage: string | null; closed: boolean; fixedIn: string | null; updateNeeded: boolean }) =>
    b.fixedIn
      ? `묶음 #${b.number} · v${b.fixedIn} 에서 수정됨${b.updateNeeded ? ' — 업데이트하십시오' : ''}`
      : `묶음 #${b.number} · 지금 단계: ${b.stage ?? (b.closed ? '닫힘' : '단계 없음')}`,
  previewHead: '공개 저장소에 그대로 등록됩니다 — 등록 전에 여기서 수정하십시오',
  previewTitle: '이슈 제목',
  previewBody: '이슈 본문',
  /** 붙을 라벨 — 주소에는 싣지 않고 제보 저장소의 작업이 붙인다(13-140) */
  previewLabels: '붙을 라벨(제보 저장소가 붙입니다)',
  hidden: (n: number) => (n > 0 ? `${n}곳을 마스킹했습니다.` : '마스킹한 곳이 없습니다.'),
  /** 공개 등록 경고(13-374 ④) — 되돌릴 수 없는 공개라 주황 태그로 남긴다. 긴 설명은 태그 title(previewHelp) */
  publicTag: '등록하면 누구나 봄 · GitHub 에서만 수정',
  /** 마스킹하는 네 가지 — 취소선 칩 */
  maskItems: ['이름', '이메일', '자산번호', '시리얼'],
  maskLabel: '넣지 않는 정보',
  serverMasks: '→ 서버가 한 번 더 마스킹',
  notIncluded: '넣지 않음',
  previewHelp: '등록한 뒤에는 GitHub 에서만 수정할 수 있고, 수정 전 내용도 GitHub 수정 기록에 누구나 볼 수 있게 남습니다. 사람 이름 · 이메일 · 자산번호 · 시리얼은 넣지 않습니다. 확인할 때 서버가 한 번 더 찾아 마스킹합니다.',
  confirmOpen: '확인하고 GitHub 열기',
  newWindow: '(새 창)',
  popupBlocked: 'GitHub 새 이슈 화면을 새 창으로 열었습니다. 열리지 않았으면 이 링크를 누르십시오 —',
  openIssue: 'GitHub 새 이슈 화면 열기',
  issueLabel: '이슈 주소',
  issueHelp: 'GitHub 에 등록한 이슈의 주소를 붙여 넣습니다 — https://github.com/<저장소>/issues/<번호>',
  issueSave: '이슈 주소 저장',

  kind: { BUG: '버그', DEFECT: '결함', FEATURE: '기능 요청', SECURITY: '보안' } satisfies Record<FeedbackKind, string>,
  status: {
    RECEIVED: '접수', REVIEWING: '검토 중', GIT_REGISTERED: 'Git 작업 등록', DONE: '완료', REJECTED: '반려',
  } satisfies Record<FeedbackStatus, string>,
} as const
