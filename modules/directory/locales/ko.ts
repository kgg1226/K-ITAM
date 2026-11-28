// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  peopleTitle: '임직원',
  peopleHelp: '조직과 직무를 여기서 정합니다. 자산을 할당하면 그 사람 직무의 보안 등급이 자산에 적용됩니다.',
  peopleEmpty: '등록된 임직원이 없습니다. 아래에서 한 명 추가하세요.',
  colEmail: '메일',
  colOrg: '조직',
  colRole: '직무',
  colAssets: '보유 자산',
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
  orgHelp: '조직 구조와 구성원을 관리합니다. 자산과 계정은 구성원의 소속 조직을 기준으로 집계됩니다.',
  orgEmpty: '등록된 조직이 없습니다. 아래에서 최상위 조직을 추가하세요.',
  orgParent: '상위 조직',
  orgRoot: '(최상위로 추가)',
  colPeople: '인원',

  roleTitle: '직무 및 보안 등급',
  // 시안의 설명문 — "기본 라이선스" 부분은 그 기능을 만든 U-8 에서 옮겼다(05-questions U1-2).
  roleHelp: '직무마다 보안 등급과 기본 라이선스를 지정합니다. 보안 등급은 C · I · A 세 점수의 합으로 정해지며, 자산을 사용자에게 할당하면 그 사용자 직무의 보안 등급이 자산에 그대로 적용됩니다.',
  roleEmpty: '등록된 직무가 없습니다. 머리의 "직무 추가" 로 만듭니다.',
  // 좌측 표 + 우측 수정 칸(U-12e, 03-decisions ⑩ S-4, 정본 Ex09)
  colInherited: '보안 등급 적용 자산',
  roleAdd: '직무 추가',
  roleNewTitle: '새 직무',
  roleEditTitle: '직무 수정',
  roleSideLabel: '직무 수정 영역',
  rolePickHint: '표에서 직무를 고르면 여기서 이름 · 점수와 기본 라이선스를 고칩니다.',
  roleTableNote: '보안 등급 적용 자산은 이 직무에서 보안 등급을 물려받은 자산 수입니다. 인원이나 적용 자산이 있는 직무는 지울 수 없습니다. 모든 재직자가 쓰는 소프트웨어는 "전사 공통" 으로 따로 관리하므로 기본 라이선스에 넣지 않습니다.',
  impactWarn: (n: number) => `점수를 바꾸면 이 직무에서 등급을 물려받은 자산 ${n}건의 점수가 함께 바뀝니다. 등급을 직접 정한 자산은 바뀌지 않습니다.`,
  colGrade: '보안 등급',
  /** CIA 점수는 직무 수정 칸에서만 보인다(screens.md "직무 및 보안 등급"). */
  ciaPick: 'CIA 점수 (C · I · A)',
  gradeResult: '결과',
  // "보안 등급이란" — 기준 문구의 기본값(screens.md, 03-decisions 7-7). 고치는 기능은 U-8 이 만든다.
  aboutTitle: '보안 등급이란',
  aboutHelp: '그 직무가 다루는 정보가 얼마나 중요한지를 나타냅니다. 아래 세 기준을 각각 1~3점으로 매기고, 세 점수의 합으로 등급을 정합니다.',
  aboutHead: { c: 'C 기밀성', i: 'I 무결성', a: 'A 가용성' },
  aboutRows: [
    {
      label: '뜻',
      c: '다루는 정보가 밖으로 새면 생기는 피해',
      i: '다루는 정보가 틀리거나 몰래 바뀌면 생기는 피해',
      a: '쓰는 시스템 · 자산을 쓸 수 없을 때 생기는 피해',
    },
    {
      label: '3점 (높음)',
      c: '개인정보, 소스 코드, 계약 · 결제 원본, 관리자 계정 · 키를 열람하거나 내려받음',
      i: '바뀌면 돈 · 계약 효력 · 운영 중인 서비스가 달라지는 정보를 수정함 (결제 · 계약 원본, 서비스 배포 · 설정)',
      a: '고객이 쓰는 서비스가 멈추거나 결제 · 정산이 안 됨 (서비스 불가)',
    },
    {
      label: '2점 (보통)',
      c: '사내 문서 · 회의록 · 내부 지표처럼 사내에만 공유하는 정보를 다룸',
      i: '사내 업무 정보를 수정하며, 잘못되면 담당자가 확인해 되돌릴 수 있음',
      a: '고객 서비스는 정상이나, 그날 안에 복구하지 않으면 사내 업무 일정이 밀림 (예: 개발 · 배포 중단)',
    },
    {
      label: '1점 (낮음)',
      c: '이미 공개했거나 공개할 예정인 자료만 다룸',
      i: '참고용 자료만 다루며, 잘못되어도 업무 결과가 바뀌지 않음',
      a: '1영업일 넘게 멈춰도 고객 서비스와 사내 일정에 지장 없음',
    },
  ],
  aboutSum: '세 점수의 합',
  // 기준 편집(03-decisions 7-7, 단계 U-8)
  criteriaEdit: '기준 편집',
  criteriaReset: '기본 문구로 되돌리기',
  criteriaHelp: (n: number) => `칸마다 ${n}자까지 적습니다.`,
  criteriaSaved: '기준 문구를 저장했습니다. 기준을 고쳐도 직무의 점수는 그대로입니다 — 직무마다 점수를 다시 확인하십시오.',
  criteriaSame: '바뀐 것이 없습니다.',
  criteriaNote: '기준 문구는 직무 및 보안 등급 수정 권한이 있으면 고칠 수 있으며, 고친 내용은 변경 이력에 남습니다.',
  roleDefaults: '기본 라이선스',
  // 임직원 상세(screens.md, 단계 U-8)
  personBack: '임직원 목록',
  personGrade: (g: number) => `보안 등급 ${g}등급`,
  personNoJob: '직무 없음',
  personNoOrg: '조직 없음',
  aboutBands: [
    { grade: 1, range: '7~9점' },
    { grade: 2, range: '5~6점' },
    { grade: 3, range: '3~4점' },
  ] as const,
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
