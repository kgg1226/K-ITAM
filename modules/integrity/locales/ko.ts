import { common } from '@/core/locales/ko'
import { IGNORED_COLUMNS } from '../rules'

export const ko = {
  ...common,

  importTitle: 'CSV 가져오기',
  // 설명문은 시안의 첫 문장이다. 둘째 문장(분류별 예시 파일)은 U-9 에서 옮긴다(05-questions U1-2).
  importHelp: 'CSV 파일로 자산을 한 번에 등록하거나 수정합니다.',
  /** 대조 규칙 — 설명문에서 내려 올리기 칸 안에 둔다. */
  importRule: '자산번호와 시리얼을 모두 대조해 새 자산은 등록하고 있는 자산은 바뀐 칸만 고칩니다. 한쪽만 맞는 행은 충돌로 보여 주고 건너뜁니다. 적용 전에 미리보기로 확인합니다.',
  importFormat: 'UTF-8 CSV, 첫 줄은 머리글, 1MB · 2,000행까지. 빈 칸은 바꾸지 않습니다. 사고 상태·실사 미확인·CIA 점수는 가져오지 않습니다.',
  importColumns: '자산번호 · 시리얼 · 이름 · 분류(코드) · 모델 · OS 제품 · OS 릴리스 · OS 에디션 · 보증 만료일 · 내용연수 만료일 · 운영 상태 · 사용자(이메일) · 속성:<열쇠>',
  importFile: 'CSV 파일',
  importUpload: '올리고 미리보기',
  importHistory: '가져오기 이력',
  importHistoryEmpty: '아직 가져온 적이 없습니다. 위에서 CSV 를 올리면 미리보기가 열립니다.',
  importColFile: '파일',
  importColWhen: '올린 시각',
  importColResult: '결과',
  importStatus: { READY: '미리보기', APPLIED: '적용함', DISCARDED: '버림', REVERTED: '되돌림' } as Record<string, string>,
  importOpen: '열기',
  importApply: '적용',
  importApplyConfirm: (n: number, u: number) => `신규 ${n}건을 등록하고 ${u}건을 고칩니다. 충돌·오류 행은 건너뜁니다. 적용할까요?`,
  importDiscard: '버리기',
  importBack: '가져오기로',
  importKind: { NEW: '신규', UPDATE: '변경', UNCHANGED: '그대로', CONFLICT: '충돌 — 건너뜀', ERROR: '오류 — 건너뜀' } as Record<string, string>,
  importCounts: (c: { created: number; updated: number; unchanged: number; conflict: number; error: number }) =>
    `신규 ${c.created} · 변경 ${c.updated} · 그대로 ${c.unchanged} · 충돌 ${c.conflict} · 오류 ${c.error}`,
  importIgnored: '가져오지 않는 칸',
  importUnknown: (cols: string) => `모르는 열은 무시합니다: ${cols}`,
  importColRow: '행',
  importColKind: '판정',
  importColDetail: '내용',
  importMatch: {
    ASSET_NO_ONLY: '자산번호만 맞음',
    SERIAL_ONLY: '시리얼만 맞음',
    DIFFERENT_ASSETS: '자산번호와 시리얼이 서로 다른 자산',
  } as Record<string, string>,
  importConflictsTitle: '건너뛴 충돌',
  importNoOriginal: '원본이 보관 기간(1개월)이 지나 지워졌습니다.',
  importDoneReady: '아직 적용하지 않았습니다. 확인하고 적용하거나 버립니다.',
  ignoredReason: (column: string) => IGNORED_COLUMNS[column] ?? '',
  actionLabel: {
    ASSIGN: '할당', RETURN: '회수', WIPE_DONE: '초기화 완료', REPAIR_IN: '수리 입고', REPAIR_OUT: '수리 완료', DISPOSE: '폐기',
  } as Record<string, string>,

  revertTitle: '되돌리기',
  revertOpen: '되돌리기…',
  revertHelp: '이 가져오기가 고친 칸을 가져오기 전 값으로 되돌립니다. 새로 등록한 자산과 상태 전이는 되돌리지 않습니다.',
  revertWill: (n: number) => `되돌릴 자산 ${n}대`,
  revertSkip: (n: number) => `건너뛸 자산 ${n}대 — 가져오기 뒤에 또 바뀌었습니다`,
  revertSkipReason: { CHANGED_LATER: '뒤에 또 바뀜', EXPIRED: '3개월 지남' } as Record<string, string>,
  revertRun: '되돌리기 실행',
  revertNothing: '되돌릴 자산이 없습니다.',
  revertCancel: '닫기',
}
