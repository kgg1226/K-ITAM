// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  peopleTitle: '임직원',
  peopleHelp: '조직과 직무를 여기서 정합니다. 직무의 등급이 자산 배정 때 복사됩니다.',
  peopleEmpty: '등록된 임직원이 없습니다. 아래에서 한 명 추가하세요.',
  colEmail: '메일',
  colOrg: '조직',
  colRole: '직무',
  colAssets: '보유 자산',
  statusLabel: { ACTIVE: '재직', ON_LEAVE: '휴직', LEFT: '퇴사' } as Record<string, string>,
  retainLabel: '파기 예정일',
  markOnLeave: '휴직',
  markActive: '재직 복귀',
  markLeft: '퇴사 처리',
  leftWarn: '보유 자산을 모두 회수한 뒤에만 퇴사 처리가 됩니다. 같은 이메일의 로그인 계정은 막혀 더는 로그인할 수 없습니다.',
  dispose: '파기',
  disposeConfirm: '파기 확정',
  disposeWarn: '되돌릴 수 없습니다 — 이름 · 이메일과 그 로그인 계정의 이름 · 이메일이 가려집니다.',
  disposed: '파기됨',
  revertLeft: '퇴사 되돌리기',
  revertConfirm: '되돌리기 확정',
  revertReason: '되돌리는 사유',
  revertWarn: '파기 전이라 되돌릴 수 있습니다. 상태는 재직이 되고 파기 예정일은 비며, 같은 이메일의 로그인 계정 막음도 풀립니다. 사유를 적으십시오.',

  orgTitle: '조직',
  orgHelp: '상·하위 조직을 5단계까지 둘 수 있습니다. 소속 임직원이 있는 조직은 지울 수 없습니다.',
  orgEmpty: '등록된 조직이 없습니다. 아래에서 최상위 조직을 추가하세요.',
  orgParent: '상위 조직',
  orgRoot: '(최상위로 추가)',
  colPeople: '인원',

  roleTitle: '직무와 등급',
  roleHelp: '등급은 기밀성 · 무결성 · 가용성 각 1~3 입니다. 등급을 바꾸면 그 직무를 물려받은 자산이 함께 갱신됩니다.',
  roleEmpty: '등록된 직무가 없습니다. 아래에서 직무를 추가하세요.',
  colCia: '등급 (C/I/A)',
  impactOne: '건의 자산이 이 직무의 등급을 물려받고 있습니다. 저장하면 함께 바뀝니다.',
  regraded: '건의 자산 등급을 함께 바꿨습니다.',
  regradeConfirm: '건의 자산 등급이 함께 바뀝니다. 계속할까요?',
  moveConfirm: '건의 보유 자산 등급이 새 직무를 따라 바뀝니다. 계속할까요?',
  regradeGo: '확인하고 저장',
  pendingLeft: '건이 아직 바뀌지 않았습니다.',
  pendingGo: '남은 건 이어 갱신',

  // 보유기간 경과 알림 (05-operations "보관 기간 정리 작업") — 알림 본문으로 그대로 남는다. 이름은 적지 않는다
  retentionTitle: (n: number) => `보유기간이 지난 퇴사자 ${n}명을 확인하세요`,
  retentionBody: (on: string, n: number) =>
    `${on} 기준으로 보유기간이 지난 퇴사자가 ${n}명 있습니다. 자동으로 지우지 않습니다 — 임직원 화면에서 진행 중인 사안이 없는지 확인한 뒤 파기하고 파기 이력을 남기십시오.`,
} as const
