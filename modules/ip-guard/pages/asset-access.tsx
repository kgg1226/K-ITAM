import type { PanelProps } from '@/core/slots'
import { AccessSection } from './access-panel'

/** 자산 상세 "접속 위치" 구획 — CSV 에 기기 이름 · 자산번호가 있어 찾은 줄만(03-decisions 13-257 ④) */
export default async function AssetAccess(props: PanelProps) {
  return AccessSection({ ...props, side: 'asset' })
}
