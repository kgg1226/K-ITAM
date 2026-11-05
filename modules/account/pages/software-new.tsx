'use client'

import { useState } from 'react'
import { ko } from '../locales/ko'
import { SoftwareForm } from './software-form'

/** 목록 위의 "추가" 버튼. 누르면 그 자리에서 폼이 열린다. */
export function SoftwareNew() {
  const [open, setOpen] = useState(false)
  return (
    <div className="software__new">
      {open ? (
        <SoftwareForm onDone={() => setOpen(false)} />
      ) : (
        <button type="button" className="btn btn--primary" onClick={() => setOpen(true)}>
          {ko.addSoftware}
        </button>
      )}
    </div>
  )
}
