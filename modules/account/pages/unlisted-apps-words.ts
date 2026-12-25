// 소프트웨어 현황 화면 머리 ⋯ 메뉴 "대상 아님 n개 보기"(13-359 ⑦ · 리뷰 R-301) 문구 — 목록 화면(cost, 서버 화면)이 ui.ts 로 받는다.
// 구획 조각(unlisted-apps.tsx)은 클라이언트 파일이라 그 안의 값은 서버 화면에서 함수로 부를 수 없어 따로 둔다.
import { ko } from '../locales/ko'

export const UNLISTED_APPS_WORDS = { hiddenMenu: ko.unlistedApps.hiddenMenu } as const
