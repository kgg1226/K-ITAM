// 비밀번호 변경(screens.md "비밀번호 변경"). 강제 변경인지(`mustChangePassword`)를 세션에서 읽어 입력 조각에 넘긴다 —
// 강제일 때만 "최초 로그인입니다 …" 를 적는다(리뷰 R-80 다). 최소 길이 설정값도 함께 넘긴다(13-338). 로그인 화면과 같은 꼴(서버 화면 + core/ui 입력 조각)이다.
import { mustChangePassword } from '@/core/auth/require-ctx'
import { PasswordForm } from '@/core/ui/password-form'
import { passwordMinLength } from '@/core/app/settings/password-length'
import { authText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: authText.passwordTitle }

export default async function PasswordPage() {
  // 최소 길이는 관리자 설정값(03-decisions 13-338) — 안내 줄 숫자 · 오류 문구가 따른다
  const [forced, minLength] = await Promise.all([mustChangePassword(), passwordMinLength()])
  return <PasswordForm forced={forced} minLength={minLength} />
}
