// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,

  peopleTitle: '임직원',
  // 목록은 보는 곳이다 — 이름 · 조직 · 직무는 상세의 "정보 수정" 한 곳에서 고친다(03-decisions 13-156, 리뷰 R-65 파)
  peopleHelp: '이름 · 조직 · 직무는 임직원 상세의 "정보 수정" 에서 고칩니다. 자산을 할당하면 그 사람 직무의 보안 등급이 자산에 적용됩니다.',
  peopleEmpty: '등록된 임직원이 없습니다. 머리의 "임직원 추가" 로 한 명 추가하십시오.',
  /** 머리 주 단추 · 추가 칸(13-119, 리뷰 R-47) — 예전에는 목록 아래에 늘 펼쳐진 폼이었다 */
  personAdd: '임직원 추가',
  personAddClose: '임직원 추가 닫기',
  colEmail: '메일',
  colOrg: '조직',
  // 직책(02-data-model person.title, 03-decisions 13-99 · 리뷰 R-54) — 직무와 다르다
  colPersonTitle: '직책',
  titleHelp: '예: 선임 · 팀장 · 인턴. 같은 이름의 사람을 가를 때 조직과 함께 보입니다.',
  colRole: '직무',
  colAssets: '보유 자산',
  retainLabel: '파기 예정일',
  markOnLeave: '휴직',
  markActive: '재직 복귀',
  markLeft: '퇴사 처리',
  // 퇴사 칸 맨 위 상자 — 로그인 막힘 한 문장만. 회수 조건은 단추 아래 `leaveBlocked` 한 곳(screens 임직원 상세, 03-decisions 13-172 · 리뷰 R-79)
  leftWarn: '같은 이메일의 로그인 계정은 막혀 더는 로그인할 수 없습니다.',
  // 파기 예정일의 가장 이른 날은 내일(03-decisions 13-172 ②) — 날짜 칸과 서버(400)가 같은 문장을 쓴다
  retainTooEarly: '파기 예정일은 내일 이후로 정하십시오.',
  // 퇴사 정리 상자(screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68) — 묶음은 위 층 조각(`person.leave`)이 그린다
  offboardTitle: '퇴사 정리',
  offboardEmpty: '정리할 것이 없습니다.',
  leaveConfirm: '퇴사 확정',
  leaveBlocked: '보유 자산을 모두 회수 접수해야 퇴사할 수 있습니다.',
  dispose: '파기',
  disposeConfirm: '파기 확정',
  disposeWarn: '되돌릴 수 없습니다 — 이름 · 이메일과 그 로그인 계정의 이름 · 이메일이 가려집니다.',
  disposed: '파기됨',
  revertLeft: '퇴사 되돌리기',
  revertConfirm: '되돌리기 확정',
  revertReason: '되돌리는 사유',
  revertWarn: '파기 전이라 되돌릴 수 있습니다. 상태는 재직이 되고 파기 예정일은 비며, 같은 이메일의 로그인 계정 막음도 풀립니다. 사유를 적으십시오.',

  orgTitle: '조직도',
  orgHelp: '조직 구조와 구성원을 관리합니다. 자산과 계정은 구성원의 소속 조직을 기준으로 집계됩니다.',
  orgEmpty: '등록된 조직이 없습니다. 머리의 "조직 추가" 로 최상위 조직을 먼저 만듭니다.',
  // 좌측 조직도 + 우측 상세(03-decisions ⑩ S-4 · S-2, 정본 Ex07, U-12e)
  orgAdd: '조직 추가',
  orgTreeTitle: '조직도',
  /** 조직도의 칸 머리(나무 목록, 13-192) */
  orgColName: '조직',
  orgColPeople: '인원',
  orgTreeNote: '숫자는 하위 조직을 포함한 인원입니다(퇴사자 제외).',
  // 같은 이름의 조직(screens 조직 "같은 이름", 13-178) — 바뀌는 이름 바로 뒤에 조사를 붙이지 않는다(13-171 ④): 이름을 따옴표로 묶고 "조직이" 를 뒤에 둔다
  orgNameTaken: (name: string) => `같은 상위 조직 아래 "${name}" 조직이 이미 있습니다.`,
  orgDupeNotice: (n: number) => `같은 상위 아래 이름이 겹치는 조직 ${n}개 — 이름을 바꿔 가르십시오`,
  orgSideLabel: '조직 상세',
  orgPickHint: '조직도에서 조직을 고르면 여기서 구성원을 보고 이름 · 상위 조직을 고칩니다.',
  orgPickHintView: '조직을 선택하면 상세가 표시됩니다.', // 수정 권한이 없는 사람(R-135, 13-230 과 같은 원칙)
  orgNewTitle: '새 조직',
  orgEditTitle: '조직 수정',
  orgMore: '조직 더 보기',
  orgName: '조직 이름',
  orgParentNone: '없음 (최상위)',
  orgMembers: '구성원',
  // 조직장 · 보유 자산 · 계정 열(03-decisions 13-18 · 13-43 · 13-44)
  orgHead: '조직장',
  orgHeadNone: '없음',
  orgHeadHelp: '이 조직에 바로 속한 재직자 가운데 고릅니다. 조직장이 퇴사하거나 다른 조직으로 옮기면 비워집니다.',
  orgAssets: '보유 자산',
  orgAssetCount: (n: number) => `${n}대`,
  orgMemberAccounts: '계정',
  orgMemberCount: (n: number) => `${n}명`,
  orgMembersEmpty: '이 조직에 바로 속한 임직원이 없습니다.',
  orgMembersNote: '이 조직에 바로 속한 임직원입니다. 하위 조직의 구성원은 조직도에서 그 조직을 고르면 보입니다.',
  orgSaved: '저장했습니다.',
  orgParent: '상위 조직',
  orgRoot: '(최상위로 추가)',
  colPeople: '인원',

  roleTitle: '직무 및 보안 등급',
  // 시안의 설명문 — "기본 라이선스" 부분은 그 기능을 만든 U-8 에서 옮겼다(05-questions U1-2).
  roleHelp: '직무마다 보안 등급과 기본 라이선스를 지정합니다. 보안 등급은 C · I · A 세 점수의 합으로 정해지며, 자산을 사용자에게 할당하면 그 사용자 직무의 보안 등급이 자산에 그대로 적용됩니다.',
  roleEmpty: '등록된 직무가 없습니다. 머리의 "직무 추가" 로 만듭니다.',
  roleEmptyView: '등록된 직무가 없습니다.', // 수정 권한이 없는 사람(R-136, 13-230 과 같은 원칙)
  // 좌측 표 + 우측 수정 칸(U-12e, 03-decisions ⑩ S-4, 정본 Ex09)
  colInherited: '보안 등급 적용 자산',
  roleAdd: '직무 추가',
  roleNewTitle: '새 직무',
  roleEditTitle: '직무 수정',
  roleSideLabel: '직무 수정 영역',
  rolePickHint: '표에서 직무를 고르면 여기서 이름 · 점수와 기본 라이선스를 고칩니다.',
  rolePickHintView: '직무를 선택하면 상세가 표시됩니다.', // 수정 권한이 없는 사람(R-136)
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
  // 머리의 주 버튼 + 더 보기(03-decisions ⑩ S-2, 정본 Ex06, U-12f)
  personEdit: '정보 수정',
  personEditTitle: '정보 수정',
  personSaved: '저장했습니다.',
  personToLeave: '휴직 처리',
  personToActive: '재직 복귀',
  personStatusGo: '바꾸기',
  personStatusWarn: (to: 'ACTIVE' | 'ON_LEAVE') => (to === 'ON_LEAVE' ? '상태를 휴직으로 바꿉니다.' : '상태를 재직으로 돌립니다.'),
  personChanges: '변경 이력 보기',
  personTabs: '임직원 상세 내용',
  personActionClose: '닫기',
  personGrade: (g: number) => `보안 등급 ${g}등급`,
  personNoJob: '직무 없음',
  personNoOrg: '조직 없음',
  /** 임직원 목록 상태 고르기 — 재직 + 휴직(03-decisions 13-53) */
  personStatusCurrent: '퇴사 제외',
  /** 임직원 상세 머리 — 관리 책임자로 맡은 것(step-U U-12k) */
  managedLabel: '관리하는',
  managedAssets: (n: number) => `자산 ${n}개`,
  managedSoftware: (n: number) => `소프트웨어 ${n}개`,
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
  retentionTitle: (n: number) => `보유기간이 지난 퇴사자 ${n}명을 확인하십시오`,
  retentionBody: (on: string, n: number) =>
    `${on} 기준으로 보유기간이 지난 퇴사자가 ${n}명 있습니다. 자동으로 지우지 않습니다 — 임직원 화면에서 진행 중인 사안이 없는지 확인한 뒤 파기하고 파기 이력을 남기십시오.`,

  // 인포그래픽형 세 카드 · 목록 카드(03-decisions 13-234 · 리뷰 R-158, 기준 그림 mockup/pages-info-1212/PeopleInfo.png)
  infoFigures: '임직원 요약',
  peopleInfoStatus: '재직 상태',
  infoTotal: (n: number) => `${n}명`,
  infoActiveUnit: '명 재직',
  peopleInfoStatusLabel: (parts: string) => `재직 상태 — ${parts}`,
  infoJob: '직무',
  infoJobNote: (n: number) => `재직자 ${n}명 기준`,
  infoJobOther: (n: number) => `그 외 ${n}개`,
  infoJobLabel: (parts: string) => `재직자 직무 — ${parts}`,
  infoOrg: '조직별 재직자',
  infoOrgNote: '하위 조직 포함 · 누르면 목록이 좁혀집니다',
  infoOrgOther: (n: number) => `그 외 ${n}곳`,
  infoHeld: '보유 자산',
  infoHeldValue: (n: number) => `${n}대`,
  infoNoAsset: '자산 없는 재직자',
  infoPeople: (n: number) => `${n}명`,
  peopleInfoEmpty: '아직 기록이 없습니다',
  peopleListTitle: '임직원 목록',
  listCount: (n: number) => `${n}건`,

  // 조직도 인포그래픽형(03-decisions 13-234 · 리뷰 R-159, 기준 그림 mockup/pages-info-1212/OrgInfo.png)
  orgBarNote: '막대 길이 = 하위 조직 포함 인원 · 퇴사자 제외',
  orgPeopleUnit: '명',
  orgAssetUnit: '대',
  orgShareOfAll: (pct: number) => `회사의 ${pct}%`,
  orgShareLabel: (what: string, part: string, all: string) => `${what} — 회사 전체 ${all} 가운데 ${part}`,
  orgDirectPeople: (n: number) => `바로 속한 사람 ${n}명`,
  orgAssetsScope: '하위 조직 포함',
  orgSplitTitle: (n: number) => `구성원 ${n}명의 소속`,
  orgSplitDirect: '직속',
  orgSplitOther: (n: number) => `그 외 ${n}곳`,
  orgSplitLabel: (parts: string) => `구성원의 소속 — ${parts}`,
  orgSplitNoChild: '하위 조직이 없습니다',
  orgFigEmpty: '아직 기록이 없습니다',
} as const
