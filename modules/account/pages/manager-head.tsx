'use client'

// 소프트웨어의 관리 책임자 머리 · 이관 확인 상자 — 모양은 core 의 하나를 쓴다(자산 상세와 같다, 단계 U-5b).
import { ManagerHead as Head, ManagerTransferBox as Box, type ManagerCandidate } from '@/core/ui/manager'
import type { SoftwareDto } from '../dto'
import { ko } from '../locales/ko'

const base = (s: SoftwareDto) => `/api/account/software/${s.id}/manager`

export function ManagerHead({ software, candidates, locale }: {
  software: SoftwareDto
  candidates: ManagerCandidate[] | null
  locale: string
}) {
  return <Head base={base(software)} view={software} candidates={candidates} locale={locale} />
}

export function ManagerTransferBox({ software }: { software: SoftwareDto }) {
  return <Box base={base(software)} view={software} body={ko.transferBody} />
}
