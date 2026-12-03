// 비밀번호 변경(screens.md "비밀번호 변경"). 강제 변경인지(`mustChangePassword`)를 세션에서 읽어 입력 조각에 넘긴다 —
// 강제일 때만 "최초 로그인입니다 …" 를 적는다(리뷰 R-80 다). 로그인 화면과 같은 꼴(서버 화면 + core/ui 입력 조각)이다.
import { mustChangePassword } from '@/core/auth/require-ctx'
import { PasswordForm } from '@/core/ui/password-form'

export default async function PasswordPage() {
  return <PasswordForm forced={await mustChangePassword()} />
}
