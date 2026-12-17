'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MAP_FILE_MAX_BYTES, MAP_NOTE_MAX, mapNoteError } from '../rules'
import { ko } from '../locales/ko'

/**
 * [새 판 올리기] 버튼과 창(screens "네트워크 구성도" 새 판 모달). 파일 하나 + 바뀐 점(필수, 200자). 판 번호 · 올린 사람 · 시각은
 * 서버가 정한다. 형식 · 크기 · 내용 확인은 서버가 다시 한다 — 여기 확인은 미리 알리는 것뿐이다.
 * 네이티브 `<dialog>` 를 `showModal()` 로 연다(로그 점검 창과 같은 꼴 — 바탕 막기 · 초점 · Esc 는 브라우저가 한다).
 */
export function MapUpload() {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [file, setFile] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 틀린 칸에 aria-invalid 를 단다(Modern Web Guidance `forms`) — 바뀐 점 문구면 바뀐 점 칸, 나머지는 파일 칸
  const noteBad = error === ko.mapNoteRequired || error === ko.mapNoteTooLong
  const fileBad = error !== '' && !noteBad

  function open() {
    setFile(null); setNote(''); setError('')
    ref.current?.showModal()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!file) { setError(ko.mapFilePick); return }
    if (file.size > MAP_FILE_MAX_BYTES) { setError(ko.mapFileTooBig); return }
    const bad = mapNoteError(note)
    if (bad) { setError(bad === 'required' ? ko.mapNoteRequired : ko.mapNoteTooLong); return }
    setBusy(true); setError('')
    const form = new FormData()
    form.set('file', file)
    form.set('note', note)
    const res = await fetch('/api/network-map', { method: 'POST', body: form }).catch(() => null)
    setBusy(false)
    if (!res || !res.ok) {
      const j = res ? await res.json().catch(() => ({})) : {}
      setError((j as { message?: string }).message ?? ko.mapFailed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--primary" aria-haspopup="dialog" onClick={open}>{ko.mapUpload}</button>
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-dlg`}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{ko.mapUpload}</h2>
        <form onSubmit={save} className="log-review__form" noValidate>
          <label className="log-review__field" htmlFor={`${id}-file`}>
            {ko.mapFieldFile}
            <input
              id={`${id}-file`} name="file" type="file" accept=".png,.pdf,.drawio,image/png,application/pdf" className="netmap__file" required
              aria-invalid={fileBad || undefined} aria-describedby={fileBad ? `${id}-err` : undefined}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); if (error) setError('') }}
            />
          </label>
          <label className="log-review__field" htmlFor={`${id}-note`}>
            {ko.mapFieldNote}
            <textarea
              id={`${id}-note`} name="note" rows={2} maxLength={MAP_NOTE_MAX} value={note} required
              aria-invalid={noteBad || undefined} aria-describedby={noteBad ? `${id}-err` : undefined}
              onChange={(e) => { setNote(e.target.value); if (error) setError('') }}
            />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{ko.mapSubmit}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
