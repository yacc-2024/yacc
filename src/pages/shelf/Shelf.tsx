import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Chip, Segmented } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { ShelfCover } from '../../components/ShelfCover'
import { ContentSwitch } from '../../components/ContentSwitch'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type ShelfNovel, type ShelfContinueItem, type VoteEventView } from '../../lib/api'
import { formatWords, novelCoverUrl, percentOf, SHELF_CATEGORIES } from '../../lib/shelf'

type Sort = 'latest' | 'hot' | 'updated'

let shelfCache: ShelfNovel[] | null = null

export function NovelCard({ novel }: { novel: ShelfNovel }) {
  return (
    <Link to={`/shelf/${novel.id}`} className="shelf-card">
      <span className="shelf-card__cover">
        <ShelfCover
          title={novel.title}
          seed={novel.coverSeed}
          src={novelCoverUrl(novel.id, novel.hasCover, novel.coverVersion)}
        />
        {novel.visibility === 'verified' ? (
          <span className="shelf-card__lock" title="仅认证成员可读">
            <Icon name="lock" size={12} />
          </span>
        ) : null}
      </span>
      <span className="shelf-card__title clamp-2">{novel.title}</span>
      <span className="shelf-card__meta">
        {novel.author ?? '匿名'} · {formatWords(novel.wordCount)}
      </span>
      <span className="shelf-card__stats">
        <span>
          <Icon name="heart" size={13} /> {novel.likes}
        </span>
        <span>
          <Icon name="bookmark" size={13} /> {novel.favorites}
        </span>
        <span>
          <Icon name="eye" size={13} /> {novel.views}
        </span>
      </span>
    </Link>
  )
}

function ContinueCard({ item }: { item: ShelfContinueItem }) {
  return (
    <Link to={`/shelf/${item.novelId}/read/${item.chapterId}`} className="shelf-continue">
      <span className="shelf-continue__cover">
        <ShelfCover
          title={item.novelTitle}
          seed={item.coverSeed}
          src={novelCoverUrl(item.novelId, item.hasCover, item.coverVersion)}
        />
      </span>
      <span className="grow">
        <span className="shelf-continue__title clamp-1">{item.novelTitle}</span>
        <span className="shelf-continue__chapter clamp-1">
          {item.chapterTitle ?? '继续阅读'}
        </span>
        <span className="shelf-continue__bar">
          <span style={{ width: `${percentOf(item.percent)}%` }} />
        </span>
        <span className="shelf-continue__hint">读到 {percentOf(item.percent)}%</span>
      </span>
    </Link>
  )
}

export function Shelf() {
  const { mode, account } = useApp()
  const [novels, setNovels] = useState<ShelfNovel[]>(shelfCache ?? [])
  const [continueItems, setContinueItems] = useState<ShelfContinueItem[]>([])
  const [loading, setLoading] = useState(mode !== 'online' ? false : !shelfCache)
  const [sort, setSort] = useState<Sort>('latest')
  const [category, setCategory] = useState('')
  const [q, setQ] = useState('')
  const [draftQ, setDraftQ] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [categoryOptions, setCategoryOptions] = useState<string[]>([])
  const [voteEvent, setVoteEvent] = useState<(VoteEventView & { myBalance: number | null }) | null>(null)
  const requestSeq = useRef(0)

  const load = useCallback(
    async (offset = 0, append = false) => {
      if (mode !== 'online') {
        setLoading(false)
        return
      }
      const seq = ++requestSeq.current
      if (!append) setLoading(true)
      try {
        const res = await api.shelfNovels({ sort, category, q, limit: 24, offset })
        if (seq !== requestSeq.current) return
        const list = res?.novels ?? []
        setHasMore(list.length >= 24)
        if (!append && !category && !q) {
          const present = new Set(list.map((novel) => novel.category || '其他'))
          setCategoryOptions(SHELF_CATEGORIES.filter((item) => present.has(item)))
        }
        setNovels((prev) => {
          const next = append ? [...prev, ...list] : list
          if (!append) shelfCache = next
          return next
        })
      } catch {
        if (!append) setNovels([])
      } finally {
        if (seq === requestSeq.current) setLoading(false)
      }
    },
    [mode, sort, category, q],
  )

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (mode !== 'online' || !account) {
      setContinueItems([])
      return
    }
    void api
      .shelfContinue()
      .then((res) => setContinueItems(res?.items ?? []))
      .catch(() => setContinueItems([]))
  }, [mode, account])

  useEffect(() => {
    if (mode !== 'online') return
    void api
      .voteEvents('bookshelf')
      .then((res) => {
        const event =
          res.events.find((e) => e.phase === 'active') ??
          res.events.find((e) => e.phase === 'ended') ??
          res.events.find((e) => e.phase === 'published')
        setVoteEvent(event ?? null)
      })
      .catch(() => setVoteEvent(null))
  }, [mode, account])

  usePageRefresh(() => load())

  // 搜索防抖
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(draftQ.trim()), 350)
    return () => window.clearTimeout(timer)
  }, [draftQ])

  const categories = categoryOptions

  return (
    <>
      <NavBar
        title="书架"
        large
        action={
          <div className="row gap-1">
            <Link to="/shelf/favorites" className="nav__action" aria-label="我的收藏">
              <Icon name="bookmark" size={20} />
            </Link>
            <Link
              to={account ? '/shelf/mine' : '/login'}
              className="nav__action"
              aria-label="我的创作"
            >
              <Icon name="edit" size={20} />
            </Link>
          </div>
        }
      />

      <div className="page__body">
        <ContentSwitch value="shelf" />
        {voteEvent ? (
          <Link to={`/shelf/vote/${voteEvent.id}`} className="card" style={{ display: 'block', padding: 16, marginTop: 14 }}>
            <div className="row gap-2" style={{ alignItems: 'center' }}>
              <span className="t-tag">{voteEvent.phase === 'active' ? '投票进行中' : voteEvent.phase === 'published' ? '排行榜已发布' : '投票已截止'}</span>
              <span className="t-caption faint">{voteEvent.ticketName}</span>
            </div>
            <div className="t-title3" style={{ marginTop: 8 }}>{voteEvent.title}</div>
            <div className="row gap-2" style={{ marginTop: 8 }}>
              {account ? (
                <span className="t-caption faint">我有 {voteEvent.myBalance ?? 0} 张票</span>
              ) : (
                <span className="t-caption faint">登录后获得票并参与</span>
              )}
              <span className="grow" />
              <span className="linklike">{voteEvent.phase === 'active' ? '去投票' : '查看'}</span>
            </div>
          </Link>
        ) : null}
        {continueItems.length > 0 ? (
          <section style={{ marginTop: 4 }}>
            <h2 className="shelf-section-title">继续阅读</h2>
            <div className="shelf-continue-row">
              {continueItems.slice(0, 6).map((item) => (
                <ContinueCard key={item.novelId} item={item} />
              ))}
            </div>
          </section>
        ) : null}

        <div className="shelf-search">
          <Icon name="search" size={17} />
          <input
            className="shelf-search__input"
            type="search"
            value={draftQ}
            placeholder="搜书名"
            aria-label="搜索书名"
            onChange={(e) => setDraftQ(e.target.value)}
          />
          {draftQ ? (
            <button
              type="button"
              className="shelf-search__clear"
              aria-label="清空搜索"
              onClick={() => setDraftQ('')}
            >
              <Icon name="close" size={15} />
            </button>
          ) : null}
        </div>

        <div className="shelf-toolbar">
          <Segmented<Sort>
            label="排序"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'latest', label: '最新' },
              { value: 'hot', label: '最热' },
              { value: 'updated', label: '最近更新' },
            ]}
          />
        </div>

        {categories.length > 0 ? (
          <div className="chips" style={{ marginTop: 10 }} role="group" aria-label="按分类筛选">
            <Chip active={!category} onClick={() => setCategory('')}>
              全部
            </Chip>
            {categories.map((item) => (
              <Chip
                key={item}
                active={category === item}
                onClick={() => setCategory(category === item ? '' : item)}
              >
                {item}
              </Chip>
            ))}
          </div>
        ) : null}

        {mode !== 'online' ? (
          <EmptyState
            icon="book"
            title="书架要联网才能看"
            desc="连上线上版本后，小说和文章会出现在这里。"
          />
        ) : loading ? (
          <Spinner label="正在加载书架" />
        ) : novels.length === 0 ? (
          <EmptyState
            icon="book"
            title={q || category ? '没有找到' : '书架还是空的'}
            desc={
              q || category
                ? '换个关键词或分类再试试。'
                : '认证成员可以把自己的小说和文章放上来。'
            }
            action={
              account?.verified ? (
                <Link to="/shelf/mine" className="btn btn--ghost" style={{ marginTop: 8 }}>
                  去写第一本
                </Link>
              ) : null
            }
          />
        ) : (
          <>
            <div className="shelf-grid">
              {novels.map((novel) => (
                <NovelCard key={novel.id} novel={novel} />
              ))}
            </div>
            {hasMore ? (
              <button
                type="button"
                className="btn btn--ghost btn--block"
                style={{ marginTop: 18 }}
                onClick={() => void load(novels.length, true)}
              >
                加载更多
              </button>
            ) : null}
          </>
        )}
      </div>
    </>
  )
}
