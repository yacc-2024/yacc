import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import {
  NavBar,
  EmptyState,
  Sheet,
  Segmented,
  useConfirm,
} from '../../components/ui'
import { Icon } from '../../components/Icon'
import { ShelfCover } from '../../components/ShelfCover'
import { Spinner } from '../../components/PullToRefresh'
import { RequireAuth } from '../../components/guards'
import { NovelCard } from './Shelf'
import {
  api,
  type ShelfNovel,
  type ShelfVisibility,
} from '../../lib/api'
import { formatWords, novelCoverUrl, statusText } from '../../lib/shelf'

export function MyWorks() {
  const { account, mode, toast } = useApp()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const [novels, setNovels] = useState<ShelfNovel[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [intro, setIntro] = useState('')
  const [tagText, setTagText] = useState('')
  const [visibility, setVisibility] = useState<ShelfVisibility>('public')
  const [busy, setBusy] = useState(false)

  const canWrite =
    Boolean(account) &&
    (account!.verified || account!.role === 'admin' || account!.role === 'superadmin')

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) {
      setLoading(false)
      return
    }
    try {
      const res = await api.shelfMyNovels()
      setNovels(res?.novels ?? [])
    } catch {
      setNovels([])
    } finally {
      setLoading(false)
    }
  }, [mode, account])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    if (!title.trim()) {
      toast('给作品起个名字', 'error')
      return
    }
    setBusy(true)
    try {
      const tags = tagText
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 5)
      const res = await api.shelfCreateNovel({
        title: title.trim(),
        intro: intro.trim(),
        tags,
        visibility,
      })
      setCreating(false)
      setTitle('')
      setIntro('')
      setTagText('')
      setVisibility('public')
      toast('作品建好了')
      navigate(`/shelf/write/${res.id}`)
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (novel: ShelfNovel) => {
    const ok = await confirm({
      title: `删除《${novel.title}》？`,
      message: '章节、评论、点赞和收藏都会一起清掉，删了不能恢复。',
      confirmText: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      await api.shelfDeleteNovel(novel.id)
      toast('已删除')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    }
  }

  return (
    <RequireAuth>
      <NavBar
        title="我的创作"
        back
        action={
          canWrite ? (
            <button
              type="button"
              className="nav__action"
              aria-label="新建作品"
              onClick={() => setCreating(true)}
            >
              <Icon name="plus" size={22} />
            </button>
          ) : null
        }
      />
      <div className="page__body">
        {!canWrite ? (
          <EmptyState
            icon="lock"
            title="认证后才能创作"
            desc="用学校或剧组的认证密钥注册账号，就可以把自己的小说和文章放上书架。"
            action={
              <Link to="/login?mode=register" className="btn btn--primary" style={{ marginTop: 10 }}>
                用密钥注册
              </Link>
            }
          />
        ) : mode !== 'online' ? (
          <EmptyState icon="book" title="要联网才能创作" desc="连上线上版本后再来。" />
        ) : loading ? (
          <Spinner label="正在加载我的作品" />
        ) : novels.length === 0 ? (
          <EmptyState
            icon="edit"
            title="还没有作品"
            desc="先建一本，再一章一章写，或者把写好的文档贴进来。"
            action={
              <button
                type="button"
                className="btn btn--primary"
                style={{ marginTop: 10 }}
                onClick={() => setCreating(true)}
              >
                新建作品
              </button>
            }
          />
        ) : (
          <div className="shelf-works">
            {novels.map((novel) => (
              <div key={novel.id} className="shelf-work">
                <Link to={`/shelf/write/${novel.id}`} className="shelf-work__main">
                  <span className="shelf-work__cover">
                    <ShelfCover
                      title={novel.title}
                      seed={novel.coverSeed}
                      src={novelCoverUrl(novel.id, novel.hasCover, novel.coverVersion)}
                    />
                  </span>
                  <span className="grow">
                    <span className="shelf-work__title clamp-1">{novel.title}</span>
                    <span className="shelf-work__meta">
                      <span className={`shelf-status shelf-status--${novel.status}`}>
                        {statusText(novel.status)}
                      </span>
                      <span>{novel.chapterCount} 章</span>
                      <span>{formatWords(novel.wordCount)}</span>
                      <span>{novel.likes} 赞</span>
                    </span>
                    {novel.reviewNote ? (
                      <span className="shelf-work__note clamp-2">审核意见：{novel.reviewNote}</span>
                    ) : null}
                  </span>
                  <Icon name="chevron-right" size={18} />
                </Link>
                <button
                  type="button"
                  className="shelf-work__del"
                  aria-label={`删除《${novel.title}》`}
                  onClick={() => void remove(novel)}
                >
                  <Icon name="trash" size={17} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <Sheet
        open={creating}
        title="新建作品"
        onClose={() => setCreating(false)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setCreating(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || !title.trim()}
              onClick={() => void create()}
            >
              {busy ? '创建中…' : '创建'}
            </button>
          </>
        }
      >
        <div className="field">
          <label className="field__label" htmlFor="shelf-new-title">
            书名
          </label>
          <input
            id="shelf-new-title"
            className="input"
            value={title}
            maxLength={40}
            placeholder="例：夏日来信"
            onChange={(e) => setTitle(e.target.value)}
          />
          <p className="field__hint">最多 40 个字，之后还能改。</p>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="shelf-new-intro">
            简介
          </label>
          <textarea
            id="shelf-new-intro"
            className="textarea"
            rows={4}
            value={intro}
            maxLength={1000}
            placeholder="一句话说说这是一个什么故事。"
            onChange={(e) => setIntro(e.target.value)}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="shelf-new-tags">
            标签
          </label>
          <input
            id="shelf-new-tags"
            className="input"
            value={tagText}
            placeholder="校园，日常（用逗号分开，最多 5 个）"
            onChange={(e) => setTagText(e.target.value)}
          />
        </div>
        <div className="field">
          <span className="field__label">谁可以读</span>
          <Segmented<ShelfVisibility>
            label="可见范围"
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: 'public', label: '所有人' },
              { value: 'verified', label: '仅认证成员' },
            ]}
          />
        </div>
      </Sheet>
    </RequireAuth>
  )
}

export function ShelfFavorites() {
  const { mode } = useApp()
  const [novels, setNovels] = useState<ShelfNovel[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (mode !== 'online') {
      setLoading(false)
      return
    }
    void api
      .shelfFavorites()
      .then((res) => setNovels(res?.novels ?? []))
      .catch(() => setNovels([]))
      .finally(() => setLoading(false))
  }, [mode])

  return (
    <RequireAuth>
      <NavBar title="书架收藏" back />
      <div className="page__body">
        {mode !== 'online' ? (
          <EmptyState icon="bookmark" title="要联网才能看收藏" />
        ) : loading ? (
          <Spinner label="正在加载收藏" />
        ) : novels.length === 0 ? (
          <EmptyState
            icon="bookmark"
            title="还没有收藏"
            desc="在作品页点一下书签，就会收在这里。"
            action={
              <Link to="/shelf" className="btn btn--ghost" style={{ marginTop: 10 }}>
                去书架逛逛
              </Link>
            }
          />
        ) : (
          <div className="shelf-grid">
            {novels.map((novel) => (
              <NovelCard key={novel.id} novel={novel} />
            ))}
          </div>
        )}
      </div>
    </RequireAuth>
  )
}
