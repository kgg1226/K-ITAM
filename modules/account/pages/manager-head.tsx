'use client'

// 소프트웨어의 관리 책임자 머리 · 이관 확인 상자 — 모양은 core 의 하나를 쓴다(자산 상세와 같다, 단계 U-5b).
import { ManagerHead as Head, ManagerTransferBox as Box } from '@/core/ui/manager'
import type { SoftwareDto } from '../dto'
import { ko } from '../locales/ko'

const base = (s: SoftwareDto) => `/api/account/software/${s.id}/manager`

export function ManagerHead({ software, pickSource, locale }: {
  software: SoftwareDto
  /** 관리 책임자 후보 주소(검색형 사람 선택) — 지정할 수 없으면 `null` */
  pickSource: string | null
  locale: string
}) {
  return <Head base={base(software)} view={software} pickSource={pickSource} locale={locale} />
}

export function ManagerTransferBox({ software }: { software: SoftwareDto }) {
  return <Box base={base(software)} view={software} body={ko.transferBody} />
}
