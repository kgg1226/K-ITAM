// FileStore 의 DB 구현(stored_file). S3 를 붙이면 같은 창구의 S3 구현을 여기 둔다.
import type { FileStore } from '@/core/domain/storage/file-store'
import { prisma } from './db'

const dbFileStore: FileStore = {
  async put(key, bytes, contentType) {
    await prisma.storedFile.upsert({
      where: { key },
      create: { key, bytes: Buffer.from(bytes), contentType, size: bytes.byteLength },
      update: { bytes: Buffer.from(bytes), contentType, size: bytes.byteLength },
    })
  },
  async get(key) {
    const row = await prisma.storedFile.findUnique({ where: { key }, select: { bytes: true } })
    return row ? new Uint8Array(row.bytes) : null
  },
  async delete(key) {
    await prisma.storedFile.deleteMany({ where: { key } })
  },
}

/**
 * 지금 쓰는 저장소. `FILE_STORE=s3` 는 아직 구현이 없어 바로 멈춘다 — 설정만 바꾸고 조용히
 * DB 에 쓰면 S3 로 옮겼다고 믿게 된다.
 */
export function fileStore(): FileStore {
  const kind = process.env.FILE_STORE ?? 'db'
  if (kind === 'db') return dbFileStore
  throw new Error(`FILE_STORE=${kind} 저장소는 아직 없습니다. 지금은 db 만 됩니다.`)
}
