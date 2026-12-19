import { common } from '@/core/locales/ko'

export const ko = {
  ...common,
  // 대시보드 "최근 변경"(screens.md "대시보드", 단계 U-7b)
  recentTitle: '최근 변경',
  recentEmpty: '최근 변경이 없습니다.',
  recentKind: { ASSIGN: '할당', RETURN: '반납', LOST_REPORT: '분실 신고', SEAT_ASSIGN: '할당', SEAT_RELEASE: '해제' },
  recentPeople: (n: number) => `${n}명`,
  // 네트워크 구성도(screens "네트워크 구성도", 03-flows 27, 리뷰 R-191). 화면 글은 13-247 대로 — 설명 문장 없음
  mapTitle: '네트워크 구성도',
  mapUpload: '새 판 업로드',
  mapEmpty: '올린 구성도가 없습니다.',
  mapCurrent: (v: number, day: string, who: string) => `판 ${v} · ${day} · ${who}`,
  mapVersionLabel: (v: number) => `판 ${v}`,
  mapPreviewAlt: (v: number) => `네트워크 구성도 판 ${v}`,
  mapDownload: '다운로드',
  mapListTitle: '판 목록',
  mapColVersion: '판',
  mapColDay: '날짜',
  mapColUploader: '올린 사람',
  mapColNote: '바뀐 점',
  mapColFile: '파일',
  mapFieldFile: '파일 (PNG · PDF · .drawio)',
  mapFieldNote: '바뀐 점',
  mapSubmit: '업로드',
  mapFilePick: '파일을 선택해야 합니다.',
  mapFileEmpty: '빈 파일입니다.',
  mapFileTooBig: '10MB 까지 받습니다.',
  mapFileKind: 'PNG · PDF · .drawio 파일만 받습니다.',
  mapNoteRequired: '바뀐 점을 적어야 합니다.',
  mapNoteTooLong: '바뀐 점은 200자까지입니다.',
  mapFailed: '올리지 못했습니다.',
} as const
