import { common } from '@/core/locales/ko'
import type { ImportGuideSpec } from '@/core/ui/import-guide'
import { ignoredReasonOf } from '../rules'

export const ko = {
  // 업무 안내의 단계 이름(flows/core-common 49 · 리뷰 R-343)
  importTaskStep: { import: 'CSV 가져오기' },
  /** 대시보드 시작 순서의 단계(flows/core-common 49, screens/lifecycle-dashboard "시작 순서", 리뷰 R-342) */
  assetStartStep: { label: '자산', sub: 'CSV 일괄 등록', button: 'CSV 가져오기', name: '자산 CSV 가져오기' },
  ...common,

  importTitle: 'CSV 가져오기',
  // 설명문은 시안 그대로다(05-questions U1-2 — 둘째 문장은 단계 U-9 에서 옮겼다).
  /** 가져오기 종류 선택의 이름(flows/integrity 14-0) — 자산 · 그 밖의 종류는 각 모듈이 등록한다 */
  importKindAsset: '자산',
  importKindLabel: '가져올 종류',
  templateTitle: '예시 파일 다운로드',
  templateManage: '속성 정의에서 관리 →',
  templateClasses: '가져올 분류',
  /** 고른 분류 칩 뒤에 화면 읽기 프로그램만 읽는 글(리뷰 R-252 — 링크에는 aria-pressed 를 쓸 수 없음) */
  templateChipOn: '선택됨',
  templateNoClass: '최하위 분류가 없습니다.',
  templateClassAdd: '분류 추가',
  templateCommon: (n: number) => `공통 열 ${n}개`,
  templateAttrs: (n: number) => `이 분류의 속성 열 ${n}개`,
  templateAttrsHelp: '속성 정의에서 자동으로 만들어집니다',
  templateAttrsEmpty: '선택한 분류에 속성이 없습니다. 공통 열만 담습니다.',
  templateColColumn: '열 이름',
  templateColAttr: '속성',
  templateColFormat: '입력 형식',
  templateColRequired: '필수',
  templateColSource: '정한 곳',
  templateRequired: '필수',
  templateOptional: '선택',
  templateInherited: (name: string) => `${name}에서 물려받음`,
  templatePreview: '예시 파일 미리보기',
  templateDownload: '예시 파일 다운로드',
  templatePick: '분류를 선택하십시오',
  uploadTitle: '파일 업로드',
  uploadDrop: 'CSV 파일을 드래그하거나 선택하십시오.',
  /**
   * 형식 태그 · 대조 칸(screens/integrity "대조 칸과 형식 태그", 13-387 ②) — 결과 이름은 건수 줄과 같다. 가져오지 않는 칸은 03-flows 14 "빼는 칸" 표,
   * 운영 상태 값은 폐기를 뺀 넷(tests/arch/import-columns 가 둘 다 대조한다)
   */
  importGuide: {
    tags: [
      'UTF-8', '1MB · 2,000행', '빈 칸 = 그대로',
      { label: '가져오지 않는 칸', items: ['사고 상태', '실사 미확인', 'CIA 점수', '관리 책임자', '구매가', '취득일', 'OS 상세 버전 기록일'] },
      {
        label: '운영 상태 값',
        items: [common.opStatus.IN_USE, common.opStatus.WIPE_REQUIRED, common.opStatus.IN_STOCK, common.opStatus.REPAIR],
        note: '폐기는 자산 상세에서',
      },
    ],
    rules: [
      { key: '자산번호 · 시리얼', when: '둘 다 맞음', mark: 'match', then: '변경 · 변경된 칸만' },
      { key: '자산번호 · 시리얼', when: '둘 다 없음', mark: 'none', then: '신규' },
      { key: '자산번호 · 시리얼', when: '한쪽만 맞음', mark: 'bad', then: '충돌 · 제외', tone: 'warn' },
    ],
  } satisfies ImportGuideSpec,
  importFile: 'CSV 파일',
  importUpload: '업로드하고 미리보기',
  importHistory: '가져오기 이력',
  importHistoryEmpty: '아직 가져온 적이 없습니다. 위에서 CSV 를 업로드하면 미리보기가 열립니다.',
  importColFile: '파일',
  importColWhen: '업로드 시각',
  importColResult: '결과',
  importStatus: { READY: '미리보기', APPLIED: '적용함', DISCARDED: '버림', REVERTED: '취소됨' } as Record<string, string>,
  importOpen: '열기',
  importApply: '적용',
  importApplyConfirm: (n: number, u: number) => `신규 ${n}건을 등록하고 ${u}건을 수정합니다. 충돌·오류 행은 건너뜁니다. 적용할까요?`,
  importDiscard: '버리기',
  importBack: '가져오기로',
  importKind: { NEW: '신규', UPDATE: '변경', UNCHANGED: '그대로', CONFLICT: '충돌 — 건너뜀', ERROR: '오류 — 건너뜀' } as Record<string, string>,
  importCounts: (c: { created: number; updated: number; unchanged: number; conflict: number; error: number }) =>
    `신규 ${c.created} · 변경 ${c.updated} · 그대로 ${c.unchanged} · 충돌 ${c.conflict} · 오류 ${c.error}`,
  importExamples: (n: number) => `예시 행 ${n}건 건너뜀`,
  /** 미리보기 · 결과 줄의 항목 — 같은 순서(13-239 ①). 1 이상일 때 충돌은 주황, 오류는 붉은색(13-387 ③) */
  importCountLabels: ['신규', '변경', '그대로', '충돌', '오류'] as const,
  /** 적용 버튼의 단위 — "m건 적용"(공통 글 importFlowText.apply) */
  importUnit: '건',
  importResultWhen: (at: string, who: string) => `· ${at} 적용 · ${who}`,
  importRevertedNote: (n: number, m: number) => `변경 ${n}건을 취소했습니다. 신규 등록 ${m}건은 그대로입니다.`,
  importIgnored: '가져오지 않는 칸',
  importUnknown: (cols: string) => `모르는 열은 무시합니다: ${cols}`,
  importColRow: '행',
  /** 가져오기 목록 · 미리보기 글(리뷰 R-248 — 화면 파일에서 옮김) */
  importRowCount: (n: number) => `${n}행`,
  importBlankCell: '(빈 칸)',
  importOld: '기존',
  importNew: '새 값',
  importColKind: '판정',
  importColDetail: '내용',
  importMatch: {
    ASSET_NO_ONLY: '자산번호만 맞음',
    SERIAL_ONLY: '시리얼만 맞음',
    DIFFERENT_ASSETS: '자산번호와 시리얼이 서로 다른 자산',
  } as Record<string, string>,
  importConflictsTitle: '건너뛴 충돌',
  importNoOriginal: '원본이 보관 기간(1개월)이 지나 삭제되었습니다.',
  importDoneReady: '아직 적용하지 않았습니다. 확인하고 적용하거나 버립니다.',
  ignoredReason: (column: string) => ignoredReasonOf(column),
  actionLabel: {
    ASSIGN: '할당', RETURN: '회수', WIPE_DONE: '초기화 완료', REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료',
  } as Record<string, string>,

  revertTitle: '가져오기 취소',
  revertOpen: '가져오기 취소…',
  revertHelp: '이 가져오기가 수정한 칸을 가져오기 전 값으로 복원합니다. 새로 등록한 자산과 상태 전이는 복원하지 않습니다.',
  revertWill: (n: number) => `복원할 자산 ${n}대`,
  revertSkip: (n: number) => `건너뛸 자산 ${n}대 — 가져오기 뒤에 또 변경되었습니다`,
  revertSkipReason: { CHANGED_LATER: '뒤에 또 변경됨', EXPIRED: '3개월 지남' } as Record<string, string>,
  revertRun: '취소 실행',
  revertNothing: '복원할 자산이 없습니다.',
  revertCancel: '닫기',
}
