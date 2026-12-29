// 이전 주소(리뷰 R-322) — 가져오기는 자산 › CSV 가져오기 한 화면이다(flows/integrity 14-0 "진입 경로"). 권한은 그 화면이 본다
import { redirect } from 'next/navigation'
import { importHref } from '@/core/ui/links'

export default async function PurchaseImportRedirect(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params
  redirect(importHref(locale, 'purchase'))
}
