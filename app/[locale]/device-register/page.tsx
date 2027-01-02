// 기기 등록(screens "기기 등록", 03-flows 1 "새 기기 등록", 13-348 ④ · 리뷰 R-292). 멀티 디바이스가 켜진 설치처에서 등록 안 된 기기로
// 비밀번호 단계를 지난 사람만 온다 — 쿠키 `ledger_step` 이 없거나 지났거나 멀티 디바이스가 꺼져 있으면 로그인 화면으로.
import { connection } from 'next/server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { readCompanyName } from '@/core/app/settings/company'
import { deviceStepState } from '@/core/app/access/multi-device'
import { STEP_COOKIE } from '@/core/domain/access/multi-device'
import { DeviceRegisterForm } from '@/core/ui/device-register-form'
import { deviceRegisterText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: deviceRegisterText.tabTitle }

export default async function DeviceRegisterPage() {
  await connection()
  const state = await deviceStepState((await cookies()).get(STEP_COOKIE)?.value)
  if (!state) redirect('/ko/login')
  return <DeviceRegisterForm companyName={await readCompanyName()} />
}
