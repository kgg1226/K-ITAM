import { countText } from '@/core/domain/money-view'
// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common } from '@/core/locales/ko'
import type { ImportGuideSpec } from '@/core/ui/import-guide'

export const ko = {
  // 직무 삭제 확인 창(confirm-0101 "새로 표시하는 곳", 리뷰 R-389)
  roleDeleteTitle: (name: string) => `'${name}' 직무를 삭제합니까?`,
  orgDeleteTitle: (name: string) => `'${name}' 조직을 삭제합니까?`,
  orgDeleteLeft: (n: number, parent: string | null) => parent
    ? `퇴사자 ${countText(n)}명은 '${parent}' 조직으로 이동합니다.` : `퇴사자 ${countText(n)}명의 조직 정보도 삭제됩니다.`,
  roleDeleteLeft: (n: number) => `퇴사자 ${countText(n)}명의 직무 정보도 삭제됩니다.`,
  roleDeleteDefaults: (n: number) => `기본 라이선스 ${countText(n)}개의 지정도 삭제됩니다.`,
  // 업무 안내의 단계 이름(flows/core-common 49 · 리뷰 R-343)
  dirTaskStep: { personAdd: '임직원 추가', personLeave: '퇴사 처리', personLeaveConfirm: '퇴사 확정', myAssets: '내 자산 · 계정' },
  /** 대시보드 시작 순서의 단계(flows/core-common 49, screens/lifecycle-dashboard "시작 순서", 리뷰 R-342) */
  startStep: { orgLabel: '조직 · 직무', orgSub: '부서 · 담당 업무', orgAdd: '조직 추가', roleAdd: '직무 추가', peopleLabel: '임직원', peopleSub: 'CSV 일괄 등록', peopleButton: 'CSV 가져오기', peopleName: '임직원 CSV 가져오기' },
  ...common,

  peopleTitle: '임직원',
  /** 임직원 상세의 탭 제목 — 이름이 방문 기록에 남지 않게 종류만(rulebook 04-ui "브라우저 탭 제목", 13-404) */
  personDetailTitle: '임직원 상세',
  peopleEmpty: '등록된 임직원이 없습니다. 화면 위 "임직원 추가" 로 한 명 추가하십시오.',
  /** 머리 주 단추 · 추가 칸(13-119, 리뷰 R-47) — 예전에는 목록 아래에 늘 펼쳐진 폼이었다 */
  personAdd: '임직원 추가',
  personAddClose: '임직원 추가 닫기',
  colEmail: '이메일',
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
  disposeWarn: '복원할 수 없습니다 — 이름 · 이메일과 그 로그인 계정의 이름 · 이메일이 마스킹됩니다.',
  disposed: '파기됨',
  revertLeft: '퇴사 취소',
  revertConfirm: '취소 확정',
  revertReason: '취소 사유',
  revertWarn: '파기 전이라 취소할 수 있습니다. 상태는 재직이 되고 파기 예정일은 비며, 같은 이메일의 로그인 계정 막음도 풀립니다. 사유를 입력하십시오.',

  orgTitle: '조직도',
  orgEmpty: '등록된 조직이 없습니다.', // 빈 상태는 첫 줄만(13-222 ⑧, R-213)
  // 좌측 조직도 + 우측 상세(03-decisions ⑩ S-4 · S-2, 정본 Ex07, U-12e)
  orgAdd: '조직 추가',
  orgTreeTitle: '조직도',
  /** 조직도의 칸 머리(나무 목록, 13-192) */
  orgColName: '조직',
  orgColPeople: '인원',
  // 같은 이름의 조직(screens 조직 "같은 이름", 13-178) — 바뀌는 이름 바로 뒤에 조사를 붙이지 않는다(13-171 ④): 이름을 따옴표로 묶고 "조직이" 를 뒤에 둔다
  orgNameTaken: (name: string) => `같은 상위 조직 아래 "${name}" 조직이 이미 있습니다.`,
  orgDupeNotice: (n: number) => `같은 상위 아래 이름이 겹치는 조직 ${n}개 — 이름을 변경해 구분하십시오`,
  orgSideLabel: '조직 상세',
  orgNewTitle: '새 조직',
  orgEditTitle: '조직 수정',
  orgMore: '조직 더 보기',
  /** "확인 필요" 보기 줄의 ⋯(13-357 ⑧) */
  personMore: '임직원 더 보기',
  orgName: '조직 이름',
  orgParentNone: '없음 (최상위)',
  orgMembers: '구성원',
  // 조직장 · 보유 자산 · 계정 열(03-decisions 13-18 · 13-43 · 13-44)
  orgHead: '조직장',
  orgHeadNone: '없음',
  orgHeadHelp: '이 조직에 바로 속한 재직자 가운데 선택합니다. 조직장이 퇴사하거나 다른 조직으로 이동하면 비워집니다.',
  orgAssets: '보유 자산',
  orgAssetCount: (n: number) => `${n}대`,
  orgMemberAccounts: '계정',
  orgMemberCount: (n: number) => `${n}명`,
  orgMembersEmpty: '이 조직에 바로 속한 임직원이 없습니다.',
  // 구성원 표 제목 — 바로 속한 사람만이라는 뜻을 제목에 담는다(13-247, 리뷰 R-186)
  orgMembersTitle: (n: number) => `구성원 · 바로 속한 ${n}명`,
  orgSaved: '저장했습니다.',
  orgParent: '상위 조직',
  orgRoot: '(최상위로 추가)',
  colPeople: '인원',

  roleTitle: '직무 및 보안 등급',
  roleEmpty: '등록된 직무가 없습니다. 화면 위 "직무 추가" 로 만듭니다.',
  roleEmptyView: '등록된 직무가 없습니다.', // 수정 권한이 없는 사람(R-136, 13-230 과 같은 원칙)
  // 좌측 표 + 우측 수정 칸(U-12e, 03-decisions ⑩ S-4, 정본 Ex09)
  colInherited: '보안 등급 적용 자산',
  roleAdd: '직무 추가',
  roleNewTitle: '새 직무',
  roleEditTitle: '직무 수정',
  roleSideLabel: '직무 수정 영역',
  rolePickHint: '표에서 직무를 선택하면 여기서 이름 · 점수와 기본 라이선스를 수정합니다.',
  rolePickHintView: '직무를 선택하면 상세가 표시됩니다.', // 수정 권한이 없는 사람(R-136)
  // 표 아래 주석을 걷고 title 로 옮김(13-374 ② · 리뷰 R-304)
  inheritedTitle: '이 직무에서 보안 등급을 물려받은 자산 수입니다.',
  removeBlocked: '인원이나 적용 자산이 있는 직무는 삭제할 수 없습니다.',
  defaultsTitle: '모든 재직자가 쓰는 소프트웨어는 "전사 공통" 으로 따로 관리하므로 기본 라이선스에 넣지 않습니다.',
  impactWarn: (n: number) => `점수를 변경하면 이 직무에서 등급을 물려받은 자산 ${n}건의 점수가 함께 변경됩니다. 등급을 직접 정한 자산은 변경되지 않습니다.`,
  colGrade: '보안 등급',
  /** CIA 점수는 직무 수정 칸에서만 보인다(screens.md "직무 및 보안 등급"). */
  ciaPick: 'CIA 점수 (C · I · A)',
  gradeResult: '결과',
  // "보안 등급이란" — 기준 문구의 기본값(screens.md, 03-decisions 7-7). 고치는 기능은 U-8 이 만든다.
  aboutTitle: '보안 등급이란',
  aboutHead: { c: 'C 기밀성', i: 'I 무결성', a: 'A 가용성' },
  aboutRows: [
    {
      label: '뜻',
      c: '다루는 정보가 밖으로 새면 생기는 피해',
      i: '다루는 정보가 틀리거나 몰래 변경되면 생기는 피해',
      a: '쓰는 시스템 · 자산을 쓸 수 없을 때 생기는 피해',
    },
    {
      label: '3점 (높음)',
      c: '개인정보, 소스 코드, 계약 · 결제 원본, 관리자 계정 · 키를 열람하거나 다운로드함',
      i: '변경되면 돈 · 계약 효력 · 운영 중인 서비스가 달라지는 정보를 수정함 (결제 · 계약 원본, 서비스 배포 · 설정)',
      a: '고객이 쓰는 서비스가 멈추거나 결제 · 정산이 안 됨 (서비스 불가)',
    },
    {
      label: '2점 (보통)',
      c: '사내 문서 · 회의록 · 내부 지표처럼 사내에만 공유하는 정보를 다룸',
      i: '사내 업무 정보를 수정하며, 잘못되면 담당자가 확인해 복원할 수 있음',
      a: '고객 서비스는 정상이나, 그날 안에 복구하지 않으면 사내 업무 일정이 밀림 (예: 개발 · 배포 중단)',
    },
    {
      label: '1점 (낮음)',
      c: '이미 공개했거나 공개할 예정인 자료만 다룸',
      i: '참고용 자료만 다루며, 잘못되어도 업무 결과가 변경되지 않음',
      a: '1영업일 넘게 멈춰도 고객 서비스와 사내 일정에 지장 없음',
    },
  ],
  // 더하기 식 · 점수 띠 · 할당 한 줄 · 기준 접음(13-374 ② · 리뷰 R-304, 기준 그림 mockup/infographic-1226/roles.png)
  aboutDim: { c: '기밀성', i: '무결성', a: '가용성' },
  aboutRange: (name: string) => `${name} 1~3`,
  aboutSumRange: '3~9',
  aboutSumLabel: '합',
  /** 점수 띠 전체를 그림 하나로 읽힌다 */
  aboutScaleLabel: '세 점수의 합 3~4점 3등급, 5~6점 2등급, 7~9점 1등급',
  aboutFlowRole: '직무',
  aboutFlowAssign: '사람에게 할당',
  aboutFlowAsset: '자산',
  aboutFlowLabel: '직무의 보안 등급은 사람에게 할당한 자산에 그대로 적용됩니다',
  criteriaToggle: (n: number) => `기준 ${n}칸`,
  // 기준 편집(03-decisions 7-7, 단계 U-8)
  criteriaEdit: '기준 수정',
  /** 기준 표 첫 칸 머리 · 임직원 가져오기의 선택 열(리뷰 R-248 — 화면 파일에서 옮김) */
  criteriaHead: '기준',
  peopleImportOptional: ['직책'],
  criteriaReset: '기본 문구 복원',
  criteriaHelp: (n: number) => `칸마다 ${n}자까지 입력합니다.`,
  criteriaSaved: '기준 문구를 저장했습니다. 기준을 수정해도 직무의 점수는 그대로입니다 — 직무마다 점수를 다시 확인하십시오.',
  criteriaSame: '변경된 것이 없습니다.',
  roleDefaults: '기본 라이선스',
  // 임직원 상세(screens.md, 단계 U-8)
  personBack: '임직원 목록',
  // 머리의 주 버튼 + 더 보기(03-decisions ⑩ S-2, 정본 Ex06, U-12f)
  personEdit: '정보 수정',
  // ── 근무지(03-flows 30 · 13-257 · 리뷰 R-195) ──
  colWorkLocation: '근무지',
  // 외부 인력(03-flows 39 · 리뷰 R-254)
  employmentLabel: '고용 형태',
  employment: { EMPLOYEE: '임직원', EXTERNAL: '외부 인력' },
  externalTag: '외부',
  vendorLabel: '소속 업체',
  endsLabel: '종료 예정',
  endsTitle: (day: string) => `종료 예정 ${day}`,
  statusExternal: '외부 인력',
  statusExternalEnded: '외부 인력 · 종료 지남',
  todayExternal: '외부 인력 종료',
  todayExternalSub: '종료 예정일 지남',
  /** 대시보드 오늘 할 일 "임직원 변경 확인"(13-376 ④) — 사유는 임직원 자동 반영 확인 필요 이유(peopleSync.reason) */
  todayPeopleCheck: '임직원 변경 확인',
  /** 외부 연동 오류 줄의 짧은 이름(13-376 ⑤) */
  todaySyncError: { TRAINING: '교육', PLEDGE: '서약', PEOPLE: '임직원' } as Record<'TRAINING' | 'PLEDGE' | 'PEOPLE', string>,
  employmentErrors: {
    vendorLong: '소속 업체는 60자까지입니다.',
    notExternal: '소속 업체 · 종료 예정일은 외부 인력에만 입력합니다.',
    badDay: '종료 예정일이 날짜가 아닙니다.',
  },
  noWorkLocation: '근무지 없음',
  workLocationErrors: {
    name: '이름을 입력해야 합니다.',
    nameLong: '이름은 40자까지입니다.',
    country: '국가를 선택해야 합니다.',
    city: '도시는 60자까지입니다.',
    duplicate: '같은 이름의 근무지가 있습니다.',
    gone: '숨긴 근무지는 선택할 수 없습니다.',
  },
  personEditTitle: '정보 수정',
  personSaved: '저장했습니다.',
  personToLeave: '휴직 처리',
  personToActive: '재직 복귀',
  personStatusGo: '변경',
  personStatusWarn: (to: 'ACTIVE' | 'ON_LEAVE') => (to === 'ON_LEAVE' ? '상태를 휴직으로 변경합니다.' : '상태를 재직으로 돌립니다.'),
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
  impactOne: '건의 자산이 이 직무의 등급을 물려받고 있습니다. 저장하면 함께 변경됩니다.',
  regraded: '건의 자산 등급을 함께 변경했습니다.',
  regradeConfirm: '건의 자산 등급이 함께 변경됩니다. 계속할까요?',
  moveConfirm: '건의 보유 자산 등급이 새 직무를 따라 변경됩니다. 계속할까요?',
  regradeGo: '확인하고 저장',
  pendingLeft: '건이 아직 변경되지 않았습니다.',
  pendingGo: '남은 건 이어 갱신',

  // 보유기간 경과 알림 (05-operations "보관 기간 정리 작업") — 알림 본문으로 그대로 남는다. 이름은 적지 않는다
  retentionTitle: (n: number) => `보유기간이 지난 퇴사자 ${n}명을 확인하십시오`,
  retentionBody: (on: string, n: number) =>
    `${on} 기준으로 보유기간이 지난 퇴사자가 ${n}명 있습니다. 자동으로 삭제하지 않습니다 — 임직원 화면에서 진행 중인 사안이 없는지 확인한 뒤 파기하고 파기 이력을 남기십시오.`,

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
  infoOrgNote: '하위 조직 포함',
  infoOrgOther: (n: number) => `그 외 ${n}곳`,
  infoHeld: '보유 자산',
  infoHeldValue: (n: number) => `${n}대`,
  infoNoAsset: '자산 없는 재직자',
  infoPeople: (n: number) => `${n}명`,
  peopleInfoEmpty: '아직 기록이 없습니다',
  peopleListTitle: '임직원 목록',

  // 조직도 인포그래픽형(03-decisions 13-234 · 리뷰 R-159, 기준 그림 mockup/pages-info-1212/OrgInfo.png)
  orgBarNote: '하위 포함 · 퇴사자 제외',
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
  // ── 임직원 가져오기(03-flows 14-1, 리뷰 R-176) — 단계 · 건수 줄은 자산 가져오기와 같은 모양(13-240)
  peopleImport: '임직원 가져오기',
  /** 가져오기 종류 선택의 이름(flows/integrity 14-0) */
  importKindPeople: '임직원',
  importKindTraining: '교육 이수',
  peopleImportBack: '← 임직원 목록',
  peopleTemplateTitle: '예시 파일 다운로드',
  peopleTemplateCols: (n: number) => `열 ${n}개`,
  peopleTemplateOptional: '비워도 됨',
  peopleTemplateDownload: '예시 파일 다운로드',
  /** 형식 태그 · 대조 칸(screens/integrity "대조 칸과 형식 태그", 13-387 ②) — 결과 이름은 건수 줄(peoplePreviewLabels)과 같다 */
  peopleGuide: {
    tags: ['1MB · 2,000행', '직책 빈 칸 = 그대로', { label: '먼저 등록할 것', items: ['조직', '직무'], note: '같은 이름의 조직이 여럿이면 "상위 › 하위"' }],
    rules: [
      { key: '이메일', when: '같은 임직원 있음', mark: 'match', then: '변경 · 변경된 칸만' },
      { key: '이메일', when: '없음', mark: 'none', then: '신규' },
      { key: '이메일', when: '퇴사한 임직원', mark: 'bad', then: '오류 · 제외', tone: 'error' },
    ],
  } satisfies ImportGuideSpec,
  peoplePreviewLabels: ['신규', '변경', '그대로', '오류'] as const,
  /** 적용 버튼의 단위 — "m명 적용"(공통 글 importFlowText.apply) */
  peopleUnit: '명',
  peoplePreviewStale: '미리보기 뒤 임직원 · 조직 · 직무가 변경되어 다시 판정했습니다. 새 미리보기를 확인한 뒤 다시 적용하십시오.',
  peopleApplied: (created: number, updated: number) => `가져오기를 적용했습니다 — 신규 ${created}명 · 변경 ${updated}명.`,
  importBlank: (col: string) => `${col} 칸이 비어 있습니다.`,
  importTooLong: (col: string, max: number) => `${col} 칸은 ${max}자까지입니다.`,
  importEmailShape: '이메일 형식이 맞지 않습니다.',
  importEmailTwice: '같은 이메일이 파일에 두 번 이상 있습니다.',
  importOrgMissing: (v: string) => `조직을 찾을 수 없습니다: "${v}"`,
  importOrgAmbiguous: (v: string) => `같은 이름의 조직이 여럿입니다. "상위 › 하위" 로 입력하십시오: "${v}"`,
  importRoleMissing: (v: string) => `직무를 찾을 수 없습니다: "${v}"`,
  importLeft: '퇴사한 임직원입니다. 퇴사 취소는 임직원 상세에서 합니다.',
  // 외부 인력 선택 열(03-flows 14-1 · 39, 리뷰 R-254)
  importEmployment: (v: string) => `고용형태는 "임직원" · "외부 인력" 중 하나입니다: "${v}"`,
  importEndsDay: (v: string) => `종료예정일은 YYYY-MM-DD 날짜입니다: "${v}"`,
  importNotExternal: '소속업체 · 종료예정일은 외부 인력에만 입력합니다.',
  importMissingCols: (cols: string) => `머리글에 열이 빠졌습니다: ${cols}`,
  importNeedRows: '머리글과 데이터가 한 행 이상 있어야 합니다.',
  importTooManyRows: '2,000행까지 받습니다. 파일을 나눠 업로드하십시오.',
  importTooBig: '1MB 까지 받습니다. 파일을 나눠 업로드하십시오.',
  importNoFile: 'CSV 파일을 선택해야 합니다.',
  // ── 보안 서약 · 교육 이수(03-flows 34, 13-284 · 리뷰 R-238, 기준 그림 pledge-training-1217) — 화면 글은 13-279 · 06-glossary
  pledgeLabel: '보안 서약',
  trainingLabel: '보안 교육',
  pledgeNone: '서약 없음',
  trainingMissing: '올해 미이수',
  pledgeFileTitle: (day: string) => `${day} 서약서 다운로드`,
  pledgeDay: '서약일',
  pledgeFile: '서약서',
  pledgeDayShape: '서약일 형식이 맞지 않습니다.',
  pledgeNeedDay: '서약서를 업로드하려면 서약일을 입력해야 합니다.',
  pledgeFuture: '서약일은 오늘 이후로 입력할 수 없습니다.',
  pledgeEmptyFile: '빈 파일입니다.',
  pledgeTooBig: '10MB 까지 받습니다.',
  pledgeLeft: '퇴사한 임직원은 서약을 기록할 수 없습니다.',
  /** 보안 등급 필터 · 직무 값 뒤 등급(03-flows 6 · 13-301 · 리뷰 R-255, 기준 그림 key-roles-1222) */
  gradeFilter: '보안 등급',
  gradeFilterValues: { 1: '주요 직무자(1등급)', 2: '2등급', 3: '3등급' } as Record<1 | 2 | 3, string>,
  gradeWord: (g: number) => `${g}등급`,
  /** 주요 직무자 명단 CSV 열(03-flows 26 "명단") — 이메일 없음 */
  keyRoleColumns: ['이름', '조직', '직책', '직무', '보안 등급', '상태'] as const,
  /** 명단을 내려받을 때 개인정보 접속기록의 범위 글 */
  keyRoleListScope: '주요 직무자 명단 다운로드',
  securityFilter: '보안',
  securityFilterValues: { pledge: '서약 없음', training: '올해 교육 미이수' },
  trainingImport: '교육 이수 가져오기',
  trainingImportTitle: '교육 이수 가져오기',
  // 보안 교육 이수 · 서약 자동 수집(03-flows 34 "자동 수집", 13-290 · 리뷰 R-244)
  syncTrainingTitle: '보안 교육 이수 자동 수집',
  syncPledgeTitle: '보안 서약 자동 수집',
  /** 외부 연동 줄 이름(13-290 ①) */
  syncLabel: { TRAINING: '보안 교육 이수', PLEDGE: '보안 서약' } as const,
  syncProvider: { XAPI: 'xAPI', DOCUSIGN: 'Docusign' } as Record<string, string>,
  syncLast: (at: string) => `마지막 수집 ${at}`,
  syncFailing: (days: number) => `수집 실패 · ${days}일`,
  syncNone: '연동 안 됨',
  syncNoRun: '수집 기록 없음',
  /** 보조 글 — 숫자만 주황(13-290 ④) */
  syncUnknown: '등록되지 않은 이메일',
  syncUnknownTitle: (label: string) => `${label} · 등록되지 않은 이메일`,
  syncUnknownCols: ['이메일', '처음 보인 날', '건수'] as const,
  syncClose: '닫기',
  /** 값의 title(13-290 ③) — "자동 수집 · xAPI · 12/19 05:40" · "가져오기 · 12/01" · "첨부 · 서약서.pdf" */
  originSync: (provider: string, at: string) => `자동 수집 · ${provider} · ${at}`,
  originImport: (at: string) => `가져오기 · ${at}`,
  originFile: (name: string) => `첨부 · ${name}`,
  trainingGuide: {
    tags: ['1MB · 2,000행', { label: '날짜 형식', items: ['YYYY-MM-DD', 'YYYY/MM/DD'] }],
    rules: [
      { key: '이메일', when: '같은 임직원 있음', mark: 'match', then: '이수' },
      { key: '이메일', when: '없음', mark: 'none', then: '미등록 · 제외', tone: 'muted' },
    ],
  } satisfies ImportGuideSpec,
  trainingPreviewLabels: ['이수', '미등록', '오류'] as const,
  trainingUnit: '건',
  trainingPreviewStale: '미리보기 뒤 임직원이 변경되어 다시 판정했습니다. 새 미리보기를 확인한 뒤 다시 적용하십시오.',
  trainingApplied: (n: number) => `교육 이수 ${n}건을 기록했습니다.`,
  trainingChecked: '정기 점검 "교육 이수 확인" 올해 줄을 완료했습니다.',
  trainingDayShape: (v: string) => `이수일 형식이 맞지 않습니다: "${v}"`,
  trainingDayFuture: (v: string) => `이수일이 오늘 이후입니다: "${v}"`,
  trainingLeft: '퇴사한 임직원입니다.',
  /** 임직원 자동 반영(03-flows 14-3 · 13-357 · 리뷰 R-300) — 화면 말은 06-glossary 화면 표기 단어집 */
  peopleSync: {
    provider: { GOOGLE: 'Google Workspace', MICROSOFT: 'Microsoft 365' } as Record<'GOOGLE' | 'MICROSOFT', string>,
    statusCheck: '확인 필요',
    /** 저장하는 이유(`PeopleSyncCheckReason`) — "조직 없음" 은 계산이라 따로 */
    reason: { SUSPENDED: '공급자에서 정지', LEFT_ACTIVE: '퇴사자 계정 활성', NO_ORG: '조직 없음' } as Record<'SUSPENDED' | 'LEFT_ACTIVE' | 'NO_ORG', string>,
    reasonOf: (r: 'SUSPENDED' | 'LEFT_ACTIVE' | 'NO_ORG') => ({ SUSPENDED: '공급자에서 정지', LEFT_ACTIVE: '퇴사자 계정 활성', NO_ORG: '조직 없음' })[r],
    noCheck: '확인 필요 줄이 없습니다.',
    hideLabel: '임직원 자동 반영 대상 아님',
    leave: '퇴사 처리',
    exclude: '대상 아님',
    excluded: '대상 아님으로 두었습니다.',
    excludeReason: '대상 아님',
    autoTag: '자동',
    autoTitle: (day: string) => `회사 계정 연결 · 처음 등록 ${day}`,
    noConn: '업무 도구 연결 정보가 없어 켤 수 없습니다.',
    failed: '회사 계정 목록을 읽지 못해 켤 수 없습니다.',
    alreadyOn: '이미 켜져 있습니다.',
    csvHead: ['이름', '이메일', '조직'],
    csvScope: '등록 예정 목록',
    restore: '복원',
    restoreLabel: '임직원 자동 반영 대상 아님 복원',
    line: (at: string, n: number) => `임직원 수집 · 마지막 ${at} · 등록 ${n}`,
    lineFailing: (days: number) => `임직원 수집 · 실패 ${days}일`,
    lineNoRun: '임직원 수집 · 수집 기록 없음',
    /** "Microsoft" 줄 갈래(리뷰 R-316) — "임직원 · 마지막 수집 … · 등록 n" */
    branch: '임직원',
    branchLast: (at: string, n: number) => `마지막 수집 ${at} · 등록 ${n}`,
    branchFailing: (days: number) => `수집 실패 · ${days}일`,
    branchNoRun: '수집 기록 없음',
    excludedButton: (n: number) => `대상 아님 ${n}개`,
    excludedTitle: '대상 아님',
    colName: '이름',
    colEmail: '이메일',
    colExcludedDay: '둔 날',
    close: '닫기',
  },
} as const
