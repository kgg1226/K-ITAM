import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteAttachment, canReadAttachment, canWriteAttachment } from '@/core/domain/auth/policy'
import { fileSize } from '@/core/domain/file-size'
import { showDate } from '@/core/ui/date'
import { listAttachments, type AttachmentTarget } from '../service'
import { ko } from '../locales/ko'
import { AttachmentDelete, AttachmentUpload } from './attachment-actions'

/**
 * 첨부 목록과 올리기(03-flows 16). 자산 상세와 계약 상세(cost, ui.ts 로)에 끼운다.
 * 계약 첨부는 비용 권한이 없으면 칸째로 그리지 않는다 — 있다는 것도 드러내지 않는다(07-permissions).
 */
export async function AttachmentPanel({ target, canWriteAsset }: {
  target: AttachmentTarget
  /** 자산 첨부일 때 서버가 그 자산으로 판정한 `can.write`(`asset` 수정 또는 관리 책임자, 단계 U-5b). 계약 첨부는 넘기지 않는다 */
  canWriteAsset?: boolean
}) {
  const ctx = await requireCtx()
  const scope = { contractId: target.contractId ?? null }
  if (!canReadAttachment(ctx, scope)) return null
  const rows = await listAttachments(ctx, target)
  // 올리기와 지우기는 판정이 다르다(05-questions U5-3). 자산 첨부는 자산 상세가 그 자산으로 판정한 값을 넘긴다 — 관리 책임자도 올린다
  const canWrite = target.assetId && canWriteAsset !== undefined ? canWriteAsset : canWriteAttachment(ctx, scope)
  const canDelete = canDeleteAttachment(ctx, scope)

  const title = target.contractId ? ko.attachContractTitle : ko.attachTitle
  // 0건이면 빈 목록 · 안내 대신 "첨부자료 0건" 과 올리기를 한 줄에(13-119, 리뷰 R-47) — 처리할 길(올리기)은 남기고 빈 칸만 뺀다
  if (rows.length === 0) {
    return (
      <div className="card attachments attachments--none">
        <h2>{ko.attachNone(title)}</h2>
        {canWrite && <AttachmentUpload target={target} />}
        {canWrite && <span className="form-help">{ko.attachHelp}</span>}
      </div>
    )
  }

  return (
    <div className="card attachments">
      <h2>{title} <span className="count">{rows.length}</span></h2>
      {(
        <ul className="attachments__list">
          {rows.map((r) => (
            <li key={r.id}>
              {/* 늘 파일로 저장된다 — 응답이 attachment 다(core/http/download.ts) */}
              <a href={`/api/attachments/${r.id}`} download>{r.filename}</a>
              <span className="form-help num">{fileSize(r.size)} · {showDate(r.at)}</span>
              {canDelete && <AttachmentDelete id={r.id} name={r.filename} />}
            </li>
          ))}
        </ul>
      )}
      {canWrite && <AttachmentUpload target={target} />}
      <p className="form-help">{ko.attachHelp}</p>
    </div>
  )
}
