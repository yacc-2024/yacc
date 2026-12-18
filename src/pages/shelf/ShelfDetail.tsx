import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Avatar } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { ShelfCover } from '../../components/ShelfCover'
import { ReportButton } from '../../components/ReportButton'
import { Spinner } from '../../components/PullToRefresh'
import { api, type ShelfDetail as ShelfDetailData } from '../../lib/api'
import { formatWords, novelCoverUrl, percentOf, statusText } from '../../lib/shelf'
import { useBookshelfVote } from '../../hooks/useBookshelfVote'

export function ShelfDetail() {
  const { id = '' } = useParams()
  const { account, mode, toast } = useApp()
  const navigate = useNavigate()
  const [data, setData] = useState<ShelfDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const bookshelfVote = useBookshelfVote(id)

  const load = useCallback(async () => {
    if (mode !== 'online') {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const res = await api.shelfNovel(id)
      setData(res)
      setError('')
    } catch (err) {
      setData(null)
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [id, mode])

  useEffect(() => {
    void load()
  }, [load])

  const requireReader = (): boolean => {
    if (!account) {
      toast('登录后才能操作', 'error')
      return false
    }
    if (!account.verified && account.role !== 'admin' && account.role !== 'superadmin') {
      toast('需要认证密钥注册后才能互动', 'error')
      return false
    }
    return true
  }

  const toggleLike = async () => {
    if (!data || !requireReader()) return
    try {
      const res = await api.shelfLike(data.novel.id)
      setData({ ...data, liked: res.liked, novel: { ...data.novel, likes: res.likes } })
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  const voteForNovel = async () => {
    if (!bookshelfVote.vote) return
    if (!account || !bookshelfVote.canVote || bookshelfVote.balance <= 0) {
      navigate(`/shelf/vote/${bookshelfVote.vote.event.id}`)
      return
    }
    try {
      await bookshelfVote.cast()
      toast('已投出一票')
    } catch (err) {
      toast(err instanceof Error ? err.message : '投票失败', 'error')
    }
  }

  const toggleFavorite = async () => {
    if (!data || !requireReader()) return
    try {
      const res = await api.shelfFavorite(data.novel.id)
      setData({
        ...data,
        favorited: res.favorited,
        novel: { ...data.novel, favorites: res.favorites },
      })
      toast(res.favorited ? '已加入收藏' : '已取消收藏')
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  if (loading) {
    return (
      <>
        <NavBar title="作品" back />
        <Spinner label="正在加载作品" />
      </>
    )
  }

  if (!data) {
    const login = error.includes('登录') || error.includes('认证')
    return (
      <>
        <NavBar title="作品" back />
        <div className="page__body">
          <EmptyState
            icon="book"
            title={error.includes('不在了') ? '作品不在了' : '暂时打不开'}
            desc={error || '这本书可能被作者收回了。'}
            action={
              login ? (
                <Link to="/login" className="btn btn--primary" style={{ marginTop: 10 }}>
                  去登录 / 认证
                </Link>
              ) : (
                <Link to="/shelf" className="btn btn--ghost" style={{ marginTop: 10 }}>
                  回书架
                </Link>
              )
            }
          />
        </div>
      </>
    )
  }

  const { novel, chapters, owner, progress } = data
  const readable = chapters.filter((c) => c.status === 'published' || owner)
  const continueChapter = progress
    ? readable.find((c) => c.id === progress.chapterId)
    : undefined
  const firstChapter = continueChapter ?? readable[0]
  const readLabel = progress && continueChapter ? `继续阅读 · ${percentOf(progress.percent)}%` : '开始阅读'

  const openRead = () => {
    if (!firstChapter) {
      toast('还没有可读的章节', 'error')
      return
    }
    navigate(`/shelf/${novel.id}/read/${firstChapter.id}`)
  }

  return (
    <>
      <NavBar
        title={novel.title}
        back
        action={
          owner ? (
            <Link to={`/shelf/write/${novel.id}`} className="nav__action" aria-label="管理作品">
              <Icon name="edit" size={20} />
            </Link>
          ) : null
        }
      />

      <div className="page__body shelf-detail">
        <div className="shelf-hero">
          <div className="shelf-hero__cover">
            <ShelfCover
              title={novel.title}
              seed={novel.coverSeed}
              src={novelCoverUrl(novel.id, novel.hasCover, novel.coverVersion)}
            />
          </div>
          <div className="shelf-hero__info">
            <h1 className="shelf-hero__title">{novel.title}</h1>
            <div className="shelf-hero__author">
              {novel.uid ? (
                <Link to={`/u/${novel.uid}`} className="row gap-2">
                  <Avatar name={novel.author ?? '?'} src={novel.avatar} size={32} />
                  <span>{novel.author ?? '匿名'}</span>
                </Link>
              ) : (
                <span>{novel.author ?? '匿名'}</span>
              )}
              <span className="shelf-dot">·</span>
              <span>{formatWords(novel.wordCount)}</span>
            </div>
            {novel.category || novel.tags.length > 0 ? (
              <div className="shelf-tags">
                {novel.category ? (
                  <span className="shelf-tag" title="书架分类">
                    {novel.category}
                  </span>
                ) : null}
                {novel.tags.map((t) => (
                  <span key={t} className="shelf-tag">
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="shelf-hero__stats">
              <span>
                <Icon name="book" size={14} /> {owner ? chapters.length : novel.publishedChapters} 章
              </span>
              <span>
                <Icon name="heart" size={14} /> {novel.likes}
              </span>
              <span>
                <Icon name="bookmark" size={14} /> {novel.favorites}
              </span>
              <span>
                <Icon name="eye" size={14} /> {novel.views}
              </span>
            </div>
            {novel.visibility === 'verified' ? (
              <p className="shelf-private">
                <Icon name="lock" size={13} /> 仅认证成员可读
              </p>
            ) : null}
          </div>
        </div>

        <div className="shelf-actions">
          <button
            type="button"
            className="btn btn--primary grow"
            onClick={openRead}
            disabled={!firstChapter}
          >
            {readLabel}
          </button>
          <button
            type="button"
            className={`shelf-iconbtn${data.liked ? ' shelf-iconbtn--on' : ''}`}
            aria-label={data.liked ? '取消点赞' : '点赞'}
            aria-pressed={data.liked}
            onClick={() => void toggleLike()}
          >
            <Icon name="heart" size={21} filled={data.liked} />
            <span>{novel.likes}</span>
          </button>
          <button
            type="button"
            className={`shelf-iconbtn${data.favorited ? ' shelf-iconbtn--on' : ''}`}
            aria-label={data.favorited ? '取消收藏' : '收藏'}
            aria-pressed={data.favorited}
            onClick={() => void toggleFavorite()}
          >
            <Icon name="bookmark" size={20} filled={data.favorited} />
            <span>{novel.favorites}</span>
          </button>
        </div>
        {bookshelfVote.vote ? (
          <button
            type="button"
            className="btn btn--ghost btn--block"
            style={{ marginTop: 10 }}
            onClick={() => void voteForNovel()}
          >
            <Icon name="heart" size={16} /> 投票给他
            {bookshelfVote.balance > 0 ? ` · 我有 ${bookshelfVote.balance} 票` : ''}
          </button>
        ) : null}

        {novel.reviewNote ? (
          <div className="shelf-note">
            <strong>审核意见</strong>
            <p>{novel.reviewNote}</p>
          </div>
        ) : null}

        {novel.intro ? <p className="shelf-intro">{novel.intro}</p> : null}

        <section className="shelf-catalog">
          <div className="shelf-catalog__head">
            <h2 className="shelf-section-title">目录</h2>
            <span className="t-caption faint">{chapters.length} 章</span>
          </div>
          {chapters.length === 0 ? (
            <p className="t-caption faint" style={{ padding: '18px 0' }}>
              还没有章节。
            </p>
          ) : (
            <div className="shelf-chapter-list">
              {chapters.map((chapter, index) => {
                const visible = chapter.status === 'published' || owner
                return visible ? (
                  <Link
                    key={chapter.id}
                    to={`/shelf/${novel.id}/read/${chapter.id}`}
                    className="shelf-chapter"
                  >
                    <span className="shelf-chapter__no">{String(index + 1).padStart(2, '0')}</span>
                    <span className="grow">
                      <span className="shelf-chapter__title">{chapter.title}</span>
                      <span className="shelf-chapter__meta">
                        {formatWords(chapter.wordCount)}
                        {owner && chapter.status !== 'published'
                          ? ` · ${statusText(chapter.status)}`
                          : ''}
                      </span>
                    </span>
                    {chapter.status !== 'published' ? (
                      <span className="shelf-chapter__lock">
                        <Icon name="lock" size={13} />
                      </span>
                    ) : null}
                  </Link>
                ) : null
              })}
            </div>
          )}
        </section>

        <div className="report-row">
          <ReportButton
            targetType="novel"
            targetId={novel.id}
            authorId={novel.authorId}
            label="举报这本作品"
          />
        </div>
      </div>
    </>
  )
}
