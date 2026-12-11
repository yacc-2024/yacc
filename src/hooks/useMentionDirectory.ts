import { useEffect, useState } from 'react'
import { api, type MentionRef } from '../lib/api'

let cached: MentionRef[] | null = null
let pending: Promise<MentionRef[]> | null = null

async function loadDirectory(): Promise<MentionRef[]> {
  if (cached) return cached
  if (!pending) {
    pending = api
      .mentionDirectory()
      .then((res) => {
        cached = res.users ?? []
        return cached
      })
      .finally(() => {
        pending = null
      })
  }
  return pending
}

/** 官方内容里的 @ 需要知道昵称对应的编号；全站只拉一次并缓存 */
export function useMentionDirectory(): MentionRef[] {
  const [users, setUsers] = useState<MentionRef[]>(cached ?? [])
  useEffect(() => {
    if (cached) {
      setUsers(cached)
      return
    }
    let alive = true
    void loadDirectory()
      .then((list) => {
        if (alive) setUsers(list)
      })
      .catch(() => {
        /* 官方内容 @ 解析失败时保持普通文字 */
      })
    return () => {
      alive = false
    }
  }, [])
  return users
}
