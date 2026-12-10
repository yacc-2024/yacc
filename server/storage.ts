/**
 * 存储抽象：业务代码只调用 Storage，不关心文件落在 D1、R2 还是 OSS。
 * 现在只有 D1 驱动；将来买存储后新增驱动即可，业务代码不用改。
 */
export interface StoredFile {
  data: Uint8Array
  mime: string
  name: string
}

export interface Storage {
  /** 返回存储键，写进 message_files.storage_key */
  put(input: { key: string; data: Uint8Array; mime: string; name: string }): Promise<void>
  get(key: string): Promise<StoredFile | null>
  delete(key: string): Promise<void>
  readonly driver: string
}

interface D1Like {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      run(): Promise<unknown>
      first<T = unknown>(): Promise<T | null>
    }
  }
}

const TABLE = 'file_blobs'

/** D1 驱动：把文件内容放在 file_blobs 表里 */
export function d1Storage(db: D1Like): Storage {
  return {
    driver: 'd1',
    async put({ key, data, mime, name }) {
      const b64 = Buffer.from(data).toString('base64')
      await db
        .prepare(
          `INSERT INTO ${TABLE} (key, name, mime, content, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET content = excluded.content`,
        )
        .bind(key, name, mime, b64, new Date().toISOString())
        .run()
    },
    async get(key) {
      const row = await db
        .prepare(`SELECT name, mime, content FROM ${TABLE} WHERE key = ?`)
        .bind(key)
        .first<{ name: string; mime: string; content: string }>()
      if (!row) return null
      return { data: Buffer.from(row.content, 'base64'), mime: row.mime, name: row.name }
    },
    async delete(key) {
      await db.prepare(`DELETE FROM ${TABLE} WHERE key = ?`).bind(key).run()
    },
  }
}

/** 以后接 R2：实现同样的接口即可，然后在入口按 env.STORAGE_DRIVER 选择驱动 */
export function pickStorage(db: D1Like): Storage {
  return d1Storage(db)
}
