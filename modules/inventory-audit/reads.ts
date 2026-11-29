// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
// 실사 결과는 자산의 실사 미확인 표시와 이력(asset_event)으로 남고, 조사 대상은 사고 상태(INVESTIGATING)로
// 분실 처리 화면에 올라간다. 회차의 결과 표 자체는 즉시 내보내기(evidence, 층 3)만 읽는다.

export type { AuditExportBriefDto, AuditExportDto, AuditStatus } from './dto'

/**
 * 가장 최근 회차의 결과와 그 이름 · 항목 수 — 즉시 내보내기 "자산 실사 결과"(03-flows 15, 단계 U-12i).
 * 권한은 실사 화면과 같다(`canReadAudit`).
 */
export { getLatestAuditForExport, getLatestAuditBrief } from './service'
