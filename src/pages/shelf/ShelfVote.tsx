import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState } from '../../components/ui'
import { Spinner } from '../../components/PullToRefresh'
import { Icon } from '../../components/Icon'
import { api, type VoteCountView, type VoteEventView, type VoteOptionView } from '../../lib/api'

type VoteData = {
  event: VoteEventView
  options: VoteOptionView[]
  counts: VoteCountView[]
  my: {
    balance: number
    ballots: Array<{ option_id: string; count: number }>
    canVote: boolean
  } | null
  result: { options: Array<VoteOptionView & { count: number; rank: number }> } | null
}

export function ShelfVote() {
  const { id = '' } = useParams()
  const location = useLocation()
  const { account, toast } = useApp()
  const backTo = location.pathname.startsWith('/events') ? '/events' : '/shelf'
  const [data, setData] = useState<VoteData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.voteEvent(id)
      setData(res as VoteData)
      setError('')
    } catch (err) {
      setData(null)
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const cast = async (optionId: string, action: 'vote' | 'unvote') => {
    if (!account) {
      toast('登录后才能投票', 'error')
      return
    }
    try {
      const res = await api.castVote(id, { optionId, count: 1, action })
      setData((prev) =>
        prev
          ? {
              ...prev,
              my: {
                balance: res.balance,
                ballots: res.ballots,
                canVote: prev.my?.canVote ?? true,
              },
            }
          : prev,
      )
      toast(action === 'vote' ? '已投出一票' : '已撤回一票')
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  if (loading) return <><NavBar title="投票" back /><Spinner label="正在加载投票" /></>
  if (!data) {
    return (
      <>
        <NavBar title="投票" back />
        <div className="page__body">
          <EmptyState
            icon="book"
            title="投票活动不在了"
            desc={error || '可能已经被取消。'}
            action={<Link to={backTo} className="btn btn--ghost" style={{ marginTop: 10 }}>返回</Link>}
          />
        </div>
      </>
    )
  }

  const { event, options, my, result } = data
  const countMap = new Map(data.counts.map((c) => [c.optionId, c.count]))
  const ballotMap = new Map((my?.ballots ?? []).map((b) => [b.option_id, b.count]))
  const active = event.phase === 'active'
  const rows = result
    ? result.options
    : options.map((option) => ({
        ...option,
        rank: 0,
        count: countMap.get(option.id) ?? 0,
      }))

  return (
    <>
      <NavBar title={event.title} back />
      <div className="page__body">
        <div className="card" style={{ padding: 16 }}>
          <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
            <div className="grow">
              <h1 className="t-title2">{event.title}</h1>
              <p className="t-caption faint" style={{ marginTop: 4 }}>
                {event.ticketName} · {event.scope === 'bookshelf' ? '书架投票' : '站内投票'}
              </p>
            </div>
            <span className="t-tag">{event.phase === 'active' ? '进行中' : event.phase === 'ended' ? '已截止' : event.phase === 'published' ? '已发布' : '未开始'}</span>
          </div>
          {event.description ? <p className="t-body" style={{ marginTop: 10 }}>{event.description}</p> : null}
          <p className="t-caption faint" style={{ marginTop: 10 }}>
            截止：{new Date(event.endAt).toLocaleString()}
          </p>
          <div className="row gap-2" style={{ marginTop: 12 }}>
            <span className="t-tag">我的票</span>
            <strong>{my?.balance ?? 0}</strong>
            <span className="t-caption faint">张</span>
          </div>
          <p className="t-caption faint" style={{ marginTop: 8, lineHeight: 1.6 }}>
            获得方式：{[
              event.rules.login.enabled ? '每日登录' : '',
              event.rules.post.enabled ? '发帖' : '',
              event.rules.comment.enabled ? '评论' : '',
              event.rules.fixed.enabled ? '管理员发放' : '',
            ].filter(Boolean).join('、') || '暂无'}
            {event.rules.allowChangeVote ? ' · 可改投' : ' · 不可撤回'}
          </p>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon="book" title="还没有候选对象" desc="等管理员添加候选后再来。" />
        ) : (
          <div className="list" style={{ marginTop: 14 }}>
            {rows.map((option) => {
              const mine = ballotMap.get(option.id) ?? 0
              const isResult = Boolean(result)
              return (
                <div key={option.id} className="list__row list__row--plain" style={{ alignItems: 'center' }}>
                  <div className="grow">
                    <span className="list__title" style={{ display: 'block' }}>
                      {isResult ? `第 ${option.rank} 名 · ` : ''}
                      {option.label}
                    </span>
                    {isResult || event.phase === 'published' ? (
                      <span className="list__sub">{option.count} 票</span>
                    ) : (
                      <span className="list__sub">我的选择：{mine} 票</span>
                    )}
                  </div>
                  {active && my?.canVote && my.balance > 0 ? (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => void cast(option.id, 'vote')}
                    >
                      投一票
                    </button>
                  ) : null}
                  {active && event.rules.allowChangeVote && mine > 0 ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => void cast(option.id, 'unvote')}
                    >
                      撤回
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}

        {event.phase === 'ended' ? (
          <p className="t-caption faint" style={{ marginTop: 18, lineHeight: 1.6 }}>
            投票已经截止，管理员核对并发布后显示最终排行榜。
          </p>
        ) : null}
        {result ? (
          <p className="t-caption faint" style={{ marginTop: 18, lineHeight: 1.6 }}>
            <Icon name="check" size={14} /> 排行榜已发布
          </p>
        ) : null}
      </div>
    </>
  )
}
