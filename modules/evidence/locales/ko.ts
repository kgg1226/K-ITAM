// 화면 문구를 한곳에 모은다. JSX 에 한국어를 직접 박지 않는다.
import { common, endpointText } from '@/core/locales/ko'
import { countText } from '@/core/domain/money-view'

export const ko = {
  // 업무 안내의 단계 이름(flows/core-common 49 · 리뷰 R-343)
  evTaskStep: { export: '내보내기' },
  ...common,

  exportTitle: '내보내기',
  exportEmpty: '아직 만든 묶음이 없습니다. 지난달 묶음은 다음 1일 09:00 에 만들어집니다.',
  exportColPeriod: '기간',
  exportDownload: '다운로드',
  exportOrigin: { SCHEDULE: '자동', CATCH_UP: '보정', MANUAL: '수동' } as Record<string, string>,
  exportFileRows: (name: string, rows: number) => `${name} ${rows}행`,
  exportFailed: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.',
  exportSource: { ui: '화면', csv: 'CSV', api: 'API', system: '시스템' } as Record<string, string>,
  exportYes: '예',
  exportNo: '아니요',
  /** 실사 결과의 확인자 칸 — 자동으로 확인한 항목(docs/flows/inventory-audit "자동 확인", 리뷰 R-435) */
  auditAutoChecker: (provider: string) => `자동(${endpointText.providerShort[provider] ?? provider})`,
  exportReadyTitle: (period: string) => `${period} 월간 내보내기를 만들었습니다`,
  exportReadyBody: (period: string, files: number) => `${period} 말일 기준 묶음(파일 ${files}개)을 만들었습니다. 내보내기 화면에서 받습니다.`,
  exportFailTitle: (period: string) => `${period} 월간 내보내기를 만들지 못했습니다`,
  exportFailBody: (period: string) => `${period} 묶음을 만들지 못했습니다. 매일 10:00 보정이 다시 시도합니다. 계속 실패하면 서버 기록을 확인하십시오.`,

  // ── 즉시 내보내기 (단계 U-12i, 정본 Ex13) ──
  newTitle: '새 내보내기',
  whatLabel: '무엇을',
  // 소프트웨어 · 원장 사용자 · 비용은 2026-12-01(03-decisions 13-107 ~ 13-110, 리뷰 R-45)
  targetLabel: {
    assets: '자산 목록', accounts: '소프트웨어 계정 목록', changes: '변경 이력', logins: '로그인 이력', audit: '자산 실사 결과',
    software: '소프트웨어', users: 'K-ITAM 사용자 · 권한', costs: '비용', recovery: '핵심 자산 복구 계획',
    // 위험 평가 자료(13-327 · 리뷰 R-279) — 자산 목록 바로 아래
    risk: '위험 평가 자료',
  } as Record<string, string>,
  targetShort: {
    assets: '자산', accounts: '소프트웨어 계정', changes: '변경 이력', logins: '로그인 이력', audit: '실사', software: '소프트웨어', users: 'K-ITAM 사용자', costs: '비용', recovery: '복구 계획', risk: '위험 평가',
  } as Record<string, string>,
  targetPeriod: '기간 적용',
  /** 비용 줄 — 파일에 기간 안의 달마다 한 칸이 붙는다(R-71, 13-165 · 13-242) */
  targetPeriodCosts: '기간 적용 · 달마다 한 칸',
  targetCount: (n: number) => `${countText(n)}건`,
  targetPeople: (n: number) => `${countText(n)}명`,
  /** 원장 사용자는 최고 관리자만(13-110) — 잠긴 줄의 까닭 */
  targetSuperadminOnly: '최고 관리자만',
  targetAudit: (name: string, n: number) => `${name} · ${countText(n)}건`,
  targetNoRound: '회차 없음',
  targetNoAccess: '볼 권한 없음',
  /** 위험 평가 자료 줄의 부가 설명(isms-ch1-survey 6절 디자인 합의) — 칸 목록은 title */
  targetRiskNote: '자산별 · 판단 칸 4개 비움',
  targetRiskTitle: '자산번호 · 이름 · 분류 · 상태 · 사용 조직 · 관리 책임자 · C·I·A · 보안 등급 · 보안 지원 종료 · PC 보안 · 클라우드 대조 · 사고(1년) · 위협 · 취약성 · 위험도 · 보호대책',
  /** 위험 평가 자료 파일의 값(03-flows 15 · 리뷰 R-279) */
  risk: {
    eosEnded: (day: string) => `${day} 종료`,
    eosOngoing: (day: string) => `지원 중 · ${day} 까지`,
    pc: { OK: '준수', FAIL: '미준수' },
    cloud: { SAME: '그대로', MISSING: '목록에 없음' },
  },
  pickedAssets: (n: number) => `선택한 ${countText(n)}대`,
  pickedAssetsLabel: (n: number) => `자산 목록 — 선택한 ${countText(n)}대`,
  pickedReset: '전체로 변경',
  changesFilteredLabel: (text: string) => `변경 이력 — 필터 조건(${text})`,
  changesPresetReset: '필터 해제',
  // 자산 목록 화면의 거르기로 왔을 때(03-decisions 13-183, screens 내보내기 "자산 목록의 조건으로 왔을 때")
  assetsFilteredLabel: (text: string, n: number) => `자산 목록 — 필터 조건(${text}) ${countText(n)}대`,
  /** 생성 기록 · 목록.txt 의 대상 — 거른 조건의 말에는 사람 이름이 들 수 있어 적지 않는다(조건 값은 기록의 "후" 에) */
  assetsFilteredRecord: (n: number) => `자산 목록 — 필터 조건 ${countText(n)}대`,
  filteredAssets: (n: number) => `필터 조건 ${countText(n)}대`,
  assetsPresetReset: '필터 해제',
  /** 거른 조건의 필터 버튼 줄 앞말 — 자산 목록 필터 줄의 이름과 같다 */
  assetsStatusSubject: '운영 상태',
  /** "값이 빈 자산" 거르기를 걸 수 없을 때(없는 정의 · 숨김) — 0건으로 걸린다(13-95 조건 3) */
  assetsFilterBlocked: '값이 빈 자산 — 걸 수 없음',
  periodLabel: '기간',
  periodFrom: '시작일',
  periodTo: '종료일',
  // "이번 달 · 지난달 · 올해" 단추(03-decisions 13-107)
  quickPeriod: { thisMonth: '이번 달', lastMonth: '지난달', thisYear: '올해' } as Record<string, string>,
  quickPeriodLabel: '기간 빠르게 선택',
  // 소프트웨어 · 원장 사용자 파일의 말
  userSuperadmin: '최고 관리자',
  userGeneral: '일반 사용자',
  userActive: '사용 중',
  userLocked: '로그인 차단',
  /** K-ITAM 사용자 · 권한의 근거 열(13-390 ③) — 변경 전 실제 권한 내보내기와 같은 글 */
  userBasis: {
    superadmin: '최고 관리자', own: '개별 추가',
    group: (name: string) => `그룹: ${name}`, manager: (label: string) => `관리 책임자: ${label}`,
  },
  periodMissing: '기간의 시작일과 종료일을 모두 입력하십시오.',
  formatLabel: '파일 형식',
  formatValue: 'CSV 묶음 (.zip)',
  maskTitle: '개인정보 마스킹',
  /** 마스킹 규칙 — 스위치 이름의 title · 화면 읽기 설명(13-390 ①). 변경 이력 · 로그인 이력을 골랐으면 뒤 문장을 잇는다 */
  maskRule: '이름은 가운데 글자를, 이메일은 앞 3글자를 제외한 부분을 마스킹합니다.',
  /** 가림을 끄면 스위치 아래 주황 한 줄(13-390 ④) */
  maskOffWarn: '이름과 이메일 원문이 저장되고, 최고 관리자에게 알림이 전송됩니다.',
  maskRuleMore: '변경 이력은 대상 · 변경 전 · 변경 후 칸을 뺍니다. 로그인 이력의 등록되지 않은 아이디는 끄더라도 마스킹합니다.',
  generate: '다운로드',
  generating: '생성 중…',
  /** 다운로드 완료 한 줄(screens/evidence "다운로드") — 12px --tx3 */
  downloadDone: (filename: string, at: string) => `다운로드함 · ${filename} · ${at}`,
  pickOne: '내보낼 대상을 하나 이상 선택하십시오.',
  /** 지어낸 예시 값 — 실제 사람이 아니다 */
  recordsTitle: '최근 내보낸 기록',
  recordsAt: '시각',
  recordsActor: '수행자',
  recordsContent: '내용',
  recordsRows: '행 수',
  recordsRowsValue: (n: number) => `${countText(n)}행`,
  recordsEmpty: '아직 내보낸 기록이 없습니다.',
  recordMasked: '마스킹',
  monthlyTitle: '월별 묶음',
  /** 제목의 title(screens/evidence "월별 묶음") — 표 아래 안내 대신 */
  monthlyHelp: '심사 제출용 · 매월 1일 09:00 자동 생성 · 5년 보관',
  monthlyMake: '선택한 달 묶음 생성',
  monthlyNoneMissing: '지난 12개월은 모두 묶음이 있습니다.',
  // ── 기간 다운로드(screens/evidence "기간 다운로드", 13-390 ②) ──
  rangeGroup: '기간 단위',
  rangeUnit: { year: '연 단위', month: '월 단위' } as Record<'year' | 'month', string>,
  rangeYearLabel: '연도',
  rangeYearOption: (year: number, count: number) => `${year}년 · ${count}개월`,
  rangeFrom: '시작 월',
  rangeTo: '종료 월',
  rangeDownload: '다운로드',
  /** 버튼의 title — 선택한 기간에 묶음이 없는 달 수 */
  rangeSkipped: (n: number) => `묶음 없음 ${n}개월 제외`,
  /** 서버의 범위 판정(화면은 같은 판정을 먼저 한다 — 순서가 반대면 공용 날짜 문장) */
  rangeProblem: {
    format: common.dateMonthInvalid,
    reversed: common.periodProblemText('reversed', true),
    outOfRange: '올해부터 3년 전 1월까지만 선택할 수 있습니다.',
  } as Record<'format' | 'reversed' | 'outOfRange', string>,
  /** 저장된 파일을 읽지 못하거나 SHA-256 이 기록과 다를 때 — 전체 실패, 그 달을 표시한다 */
  rangeBroken: (months: string[]) => `${months.join(' · ')} 묶음 파일이 없거나 무결성 확인값이 기록과 다릅니다. 파일을 전송하지 않았습니다.`,
  /** 최근 내보낸 기록 제목 오른쪽 회색 링크(13-390 ②) */
  recordsAll: '변경 이력에서 전체 보기 →',
  monthlyColMade: '생성',
  monthlyColFiles: '포함 파일',
  monthlyColCheck: '무결성 확인값(SHA-256)',
  monthlyFiles: (names: string[]) => `${names.join(' · ')} (${names.length}개)`,
  instantTooMany: (label: string, limit: number) => `${label}의 행이 ${countText(limit)}행을 넘어 만들지 않았습니다. 대상을 줄이십시오.`,
  instantNoRound: '실사 회차가 없어 자산 실사 결과를 만들 수 없습니다.',
  instantNoPicked: '선택한 자산이 없습니다. 자산 목록에서 다시 선택하십시오.',
} as const
