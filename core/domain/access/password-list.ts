// 흔한 · 유출된 비밀번호 판정(03-decisions 13-305 · 13-338 ⑤). 목록이 커서(수만 건) 서버에서만 읽는다 — 비밀번호 변경 화면은 이 파일을 import 하지 않는다.

import { COMMON_PASSWORDS } from './common-passwords'

const COMMON = new Set(COMMON_PASSWORDS)

/**
 * 흔하거나 유출된 비밀번호인가 — 내장 목록과 **대소문자를 가리지 않고 통째로** 맞댄다.
 * 저장할 때만 본다(입력 중에는 판정하지 않는다). 목록에는 8자 이상만 있다 — 더 짧은 것은 설정 하한(8자)이 먼저 거절한다.
 */
export const isCommonPassword = (password: string) => COMMON.has(password.toLowerCase())
