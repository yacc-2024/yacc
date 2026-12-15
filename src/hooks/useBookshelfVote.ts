import { useCallback, useEffect, useState } from 'react'
import { api, type VoteEventView, type VoteOptionView } from '../lib/api'
import { useApp } from '../state/AppContext'

export interface BookshelfVoteState {
  event: VoteEventView
  option: VoteOptionView
  balance: number
  canVote: boolean
}

/** 当前作品在一个进行中的书架投票里对应的票入口。 */
export function useBookshelfVote(novelId: string) {
  const { mode, account } = useApp()
  const [state, setState] = useState<BookshelfVoteState | null>(null)

  const load = useCallback(async () => {
    if (mode !== 'online' || !novelId) {
      setState(null)
      return
    }
    try {
      const events = await api.voteEvents('bookshelf')
      const event = events.events.find((item) => item.phase === 'active')
      if (!event) {
        setState(null)
        return
      }
      const detail = await api.voteEvent(event.id)
      const option = detail.options.find(
        (item) => item.target_type === 'novel' && item.target_id === novelId,
      )
      if (!option) {
        setState(null)
        return
      }
      setState({
        event: detail.event,
        option,
        balance: detail.my?.balance ?? 0,
        canVote: Boolean(detail.my?.canVote),
      })
    } catch {
      setState(null)
    }
  }, [mode, novelId, account])

  useEffect(() => {
    void load()
  }, [load])

  const cast = useCallback(async () => {
    if (!state) return null
    const res = await api.castVote(state.event.id, {
      optionId: state.option.id,
      count: 1,
    })
    setState((prev) => (prev ? { ...prev, balance: res.balance } : prev))
    return res
  }, [state])

  return { ...(state ?? {}), vote: state, balance: state?.balance ?? 0, canVote: state?.canVote ?? false, cast, reload: load }
}
