// 이전 주소 — 속성 정의는 분류 화면의 "속성" 카드다(screens "분류", 03-decisions 13-464). 고른 분류와 연 칸을 그대로 넘긴다. 권한은 그 화면이 본다
import { redirect } from 'next/navigation'
import { attrDefsHref } from '@/core/ui/links'

export default async function AttributesRedirect(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ classId?: string; edit?: string; new?: string }>
}) {
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  redirect(attrDefsHref(locale, { classId: q.classId, attr: q.new === '1' ? 'new' : q.edit }))
}
