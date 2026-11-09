import { requireCtx } from '@/core/auth/require-ctx'
import { canReadAttachment, canWriteAttachment } from '@/core/domain/auth/policy'
import { fileSize } from '@/core/domain/file-size'
import { listAttachments, type AttachmentTarget } from '../service'
import { ko } from '../locales/ko'
import { AttachmentDelete, AttachmentUpload } from './attachment-actions'

/**
 * 첨부 목록과 올리기(03-flows 16). 자산 상세와 계약 상세(cost, ui.ts 로)에 끼운다.
 * 계약 첨부는 비용 권한이 없으면 칸째로 그리지 않는다 — 있다는 것도 드러내지 않는다(07-permissions).
 */
export async function AttachmentPanel({ target }: { target: AttachmentTarget }) {
  const ctx = await requireCtx()
  const scope = { contractId: target.contractId ?? null }
  if (!canReadAttachment(ctx, scope)) return null
  const rows = await listAttachments(ctx, target)
  const canWrite = canWriteAttachment(ctx, scope)

  return (
    <div className="card attachments">
      <h2>{target.contractId ? ko.attachContractTitle : ko.attachTitle} <span className="count">{rows.length}</span></h2>
      {rows.length === 0 ? <p className="empty">{ko.attachEmpty}</p> : (
        <ul className="attachments__list">
          {rows.map((r) => (
            <li key={r.id}>
              {/* 늘 파일로 저장된다 — 응답이 attachment 다(core/http/download.ts) */}
              <a href={`/api/attachments/${r.id}`} download>{r.filename}</a>
              <span className="form-help num">{fileSize(r.size)} · {r.at}</span>
              {canWrite && <AttachmentDelete id={r.id} name={r.filename} />}
            </li>
          ))}
        </ul>
      )}
      {canWrite && <AttachmentUpload target={target} />}
      <p className="form-help">{ko.attachHelp}</p>
    </div>
  )
}
