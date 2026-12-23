// 클라우드 탭 상자의 글(화면 · PNG 가 같이 쓴다 — 리뷰 R-294)
import type { MapBox } from '@/core/domain/cloud/map-layout'
import { ko } from '../locales/ko'

/** 상자 보조 줄 — 종류 · 대수 · 가용 영역 · "모든 주소 허용" · "원장 없음"(README "상자") */
export function boxSub(b: MapBox): string {
  if (b.more) return ko.cloudMore(b.ids.length)
  const parts = [b.group ? ko.cloudGroupSub(b.ids.length) : ko.cloudKind[b.kind] ?? b.kind]
  if (b.azs.length > 1) parts.push(b.azs.join(' · '))
  if (b.open) parts.push(ko.cloudOpen)
  if (b.missing) parts.push(ko.cloudMissing)
  return parts.join(' · ')
}

/** 상자 이름 — 묶음이면 범위 이름, 없으면 "첫 이름 외 n" */
export function boxName(b: MapBox): string {
  if (b.more) return ko.cloudFirstMore(b.firstName, b.ids.length - 1)
  if (b.group) return b.name ?? ko.cloudFirstMore(b.firstName, b.ids.length - 1)
  return b.name ?? b.ids[0]!
}
