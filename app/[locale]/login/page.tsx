// 로그인(screens.md "로그인"). 제목 아래에 회사명(app_setting.companyName)을 보인다(2026-11-24, 05-questions U6-3).
// 로그인 전 화면이라 세션을 읽지 않는다 — 회사명 한 줄만 읽어 입력 조각에 넘긴다.
import { connection } from 'next/server'
import { readCompanyName } from '@/core/app/settings/company'
import { LoginForm } from '@/core/ui/login-form'

export default async function LoginPage() {
  // 요청 때 읽는다 — 빌드 때 미리 그리면 DB 가 없는 빌드에서 깨지고, 바꾼 회사명이 보이지 않는다.
  await connection()
  return <LoginForm companyName={await readCompanyName()} />
}
