import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import {
  NavBar,
  EmptyState,
  Segmented,
  Sheet,
} from '../../components/ui'
import { Icon } from '../../components/Icon'
import { ShelfCover } from '../../components/ShelfCover'
import { Spinner } from '../../components/PullToRefresh'
import { api, type ShelfChapter, type ShelfNovel } from '../../lib/api'
import { formatWords, novelCoverUrl, statusText, SHELF_CATEGORIES } from '../../lib/shelf'

type Kind = 'book' | 'chapter'

type RejectTarget = {
  kind: Kind
  novelId: string
  chapterId?: string
  title: string
}

type EditTarget = {
  kind: Kind
  novelId: string
  chapterId?: string
  title: string
}

export function ShelfReview() {
  const { toast } = useApp()
  const [kind, setKind] = useState<Kind>('book')
  const [queueStatus, setQueueStatus] = useState<'pending' | 'published'>('pending')
  const [novels, setNovels] = useState<ShelfNovel[]>([])
  const [chapters, setChapters] = useState<ShelfChapter[]>([])
  const [loading, setLoading] = useState(true)
  const [moderation, setModeration] = useState<'on' | 'off'>('on')
  const [reviewMode, setReviewMode] = useState<'book' | 'chapter'>('book')
  const [rejecting, setRejecting] = useState<RejectTarget | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editIntro, setEditIntro] = useState('')
  const [editCategory, setEditCategory] = useState('其他')
  const [editChapters, setEditChapters] = useState<
    Array<{ id: string; title: string; content: string; sort: number }>
  >([])
  const [editLoading, setEditLoading] = useState(false)

  const loadSettings = useCallback(async () => {
    try {
      const res = await api.settings()
      setModeration(res.novelModeration === 'off' ? 'off' : 'on')
      setReviewMode(res.novelReviewMode === 'chapter' ? 'chapter' : 'book')
    } catch {
      /* 忽略 */
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.adminShelfQueue(kind, queueStatus)
      setNovels(res?.novels ?? [])
      setChapters(res?.chapters ?? [])
    } catch (err) {
      // 503 等临时错误保留旧列表，不要让审核队列突然变空
      toast(err instanceof Error ? err.message : '加载失败，请稍后重试', 'error')
    } finally {
      setLoading(false)
    }
  }, [kind, queueStatus, toast])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const saveSettings = async (patch: {
    novelModeration?: 'on' | 'off'
    novelReviewMode?: 'book' | 'chapter'
  }) => {
    try {
      const res = await api.setShelfSettings(patch)
      setModeration(res.novelModeration === 'off' ? 'off' : 'on')
      setReviewMode(res.novelReviewMode === 'chapter' ? 'chapter' : 'book')
      toast('设置已更新')
    } catch (err) {
      toast(err instanceof Error ? err.message : '设置失败', 'error')
    }
  }

  const approveNovel = async (novel: ShelfNovel) => {
    setBusy(true)
    try {
      await api.adminReviewNovel(novel.id, 'approve')
      toast(`《${novel.title}》已通过`)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const approveChapter = async (chapter: ShelfChapter) => {
    setBusy(true)
    try {
      await api.adminReviewChapter(chapter.novelId, chapter.id, 'approve')
      toast(`「${chapter.title}」已通过`)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const submitReject = async () => {
    if (!rejecting) return
    const text = note.trim()
    if (!text) {
      toast('驳回要写理由', 'error')
      return
    }
    setBusy(true)
    try {
      if (rejecting.kind === 'book') {
        await api.adminReviewNovel(rejecting.novelId, 'reject', text)
      } else if (rejecting.chapterId) {
        await api.adminReviewChapter(
          rejecting.novelId,
          rejecting.chapterId,
          'reject',
          text,
        )
      }
      toast('已驳回')
      setRejecting(null)
      setNote('')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const openEditor = async (target: EditTarget) => {
    setEditing(target)
    setEditLoading(true)
    try {
      const res = await api.adminNovelEdit(target.novelId)
      setEditTitle(res.novel.title)
      setEditIntro(res.novel.intro)
      setEditCategory(res.novel.category || '其他')
      setEditChapters(
        res.chapters.map((c) => ({
          id: c.id,
          title: c.title,
          content: c.content,
          sort: c.sort,
        })),
      )
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载内容失败', 'error')
      setEditing(null)
    } finally {
      setEditLoading(false)
    }
  }

  const saveEditor = async () => {
    if (!editing) return
    setBusy(true)
    try {
      const selected = editing.chapterId
        ? editChapters.filter((c) => c.id === editing.chapterId)
        : editChapters
      const res = await api.adminSaveNovelEdit(editing.novelId, {
        ...(editing.chapterId
          ? {}
          : { title: editTitle, intro: editIntro, category: editCategory }),
        chapters: selected.map((c) => ({
          id: c.id,
          title: c.title,
          content: c.content,
          sort: c.sort,
        })),
      })
      toast(res.changed ? '已修改，原作者会收到通知' : '没有改动')
      setEditing(null)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const setChapterField = (index: number, patch: { title?: string; content?: string }) => {
    setEditChapters((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }

  const moveChapter = (index: number, direction: -1 | 1) => {
    setEditChapters((prev) => {
      const target = index + direction
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next.map((chapter, i) => ({ ...chapter, sort: i }))
    })
  }

  const pendingCount = kind === 'book' ? novels.length : chapters.length

  return (
    <>
      <NavBar title="书架审核" back />
      <div className="page__body">
        <div className="card shelf-admin-settings" style={{ marginTop: 8 }}>
          <p className="t-title3">书架设置</p>
          <div className="field" style={{ marginTop: 12 }}>
            <span className="field__label">发布审核</span>
            <Segmented<'on' | 'off'>
              label="发布审核"
              value={moderation}
              onChange={(v) => void saveSettings({ novelModeration: v })}
              options={[
                { value: 'on', label: '需要审核' },
                { value: 'off', label: '直接发布' },
              ]}
            />
          </div>
          <div className="field">
            <span className="field__label">审核方式</span>
            <Segmented<'book' | 'chapter'>
              label="审核方式"
              value={reviewMode}
              onChange={(v) => void saveSettings({ novelReviewMode: v })}
              options={[
                { value: 'book', label: '整本审核' },
                { value: 'chapter', label: '逐章审核' },
              ]}
            />
            <p className="field__hint">
              整本审核：作者整本提交，通过后全部章节一起上线。逐章审核：作者逐章提交，通过一章上线一章。
            </p>
          </div>
        </div>

        <div style={{ marginTop: 18 }}>
          <Segmented<Kind>
            label="审核队列"
            value={kind}
            onChange={(v) => setKind(v)}
            options={[
              { value: 'book', label: '整本' },
              { value: 'chapter', label: '章节' },
            ]}
          />
          <div style={{ marginTop: 10 }}>
            <Segmented<'pending' | 'published'>
              label="内容状态"
              value={queueStatus}
              onChange={setQueueStatus}
              options={[
                { value: 'pending', label: '待审核' },
                { value: 'published', label: '已发布' },
              ]}
            />
          </div>
        </div>

        {loading ? (
          <Spinner label="正在加载待审内容" />
        ) : pendingCount === 0 ? (
          <EmptyState
            icon="check"
            title={queueStatus === 'pending' ? '没有待审内容' : '还没有已发布内容'}
            desc={
              queueStatus === 'pending'
                ? kind === 'book'
                  ? '整本提交的作品会出现在这里。'
                  : '逐章提交的章节会出现在这里。'
                : '已发布的作品可以在这里调整分类和文字内容。'
            }
          />
        ) : kind === 'book' ? (
          <div className="shelf-review-list">
            {novels.map((novel) => (
              <div key={novel.id} className="shelf-review">
                <span className="shelf-review__cover">
                  <ShelfCover
                    title={novel.title}
                    seed={novel.coverSeed}
                    src={novelCoverUrl(novel.id, novel.hasCover, novel.coverVersion)}
                  />
                </span>
                <div className="grow">
                  <p className="shelf-review__title">{novel.title}</p>
                  <p className="t-caption faint">
                    {novel.author ?? '匿名'} · {novel.chapterCount} 章 ·{' '}
                    {formatWords(novel.wordCount)}
                  </p>
                  <p className="t-tag faint">{novel.updatedAt.slice(0, 16).replace('T', ' ')} 提交</p>
                  <div className="shelf-review__ops">
                    <Link to={`/shelf/${novel.id}`} className="btn btn--ghost btn--sm">
                      查看
                    </Link>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void openEditor({
                          kind: 'book',
                          novelId: novel.id,
                          title: novel.title,
                        })
                      }
                    >
                      修改
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={busy || queueStatus !== 'pending'}
                      onClick={() => void approveNovel(novel)}
                    >
                      通过
                    </button>
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      disabled={busy}
                      onClick={() => {
                        setRejecting({
                          kind: 'book',
                          novelId: novel.id,
                          title: novel.title,
                        })
                        setNote('')
                      }}
                    >
                      驳回
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="shelf-review-list">
            {chapters.map((chapter) => (
              <div key={chapter.id} className="shelf-review shelf-review--chapter">
                <span className="shelf-review__icon">
                  <Icon name="book" size={20} />
                </span>
                <div className="grow">
                  <p className="shelf-review__title">{chapter.title}</p>
                  <p className="t-caption faint">
                    {chapter.novelTitle ?? '作品'} · {chapter.author ?? '匿名'} ·{' '}
                    {formatWords(chapter.wordCount)}
                  </p>
                  <p className="t-tag faint">
                    {chapter.updatedAt.slice(0, 16).replace('T', ' ')} 提交 ·{' '}
                    {statusText(chapter.status)}
                  </p>
                  <div className="shelf-review__ops">
                    <Link
                      to={`/shelf/${chapter.novelId}/read/${chapter.id}`}
                      className="btn btn--ghost btn--sm"
                    >
                      查看
                    </Link>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void openEditor({
                          kind: 'chapter',
                          novelId: chapter.novelId,
                          chapterId: chapter.id,
                          title: chapter.title,
                        })
                      }
                    >
                      修改
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={busy || queueStatus !== 'pending'}
                      onClick={() => void approveChapter(chapter)}
                    >
                      通过
                    </button>
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      disabled={busy}
                      onClick={() => {
                        setRejecting({
                          kind: 'chapter',
                          novelId: chapter.novelId,
                          chapterId: chapter.id,
                          title: chapter.title,
                        })
                        setNote('')
                      }}
                    >
                      驳回
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Sheet
        open={!!rejecting}
        title={rejecting ? `驳回「${rejecting.title}」` : '驳回'}
        onClose={() => setRejecting(null)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setRejecting(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--danger"
              disabled={busy || !note.trim()}
              onClick={() => void submitReject()}
            >
              {busy ? '提交中…' : '确认驳回'}
            </button>
          </>
        }
      >
        <div className="field">
          <label className="field__label" htmlFor="shelf-reject-note">
            驳回理由
          </label>
          <textarea
            id="shelf-reject-note"
            className="textarea"
            rows={4}
            maxLength={200}
            value={note}
            placeholder="作者能看到这段意见，写清楚哪里需要改。"
            onChange={(e) => setNote(e.target.value)}
          />
          <p className="field__hint">必填，最多 200 字。</p>
        </div>
      </Sheet>

      <Sheet
        open={!!editing}
        title={editing ? `修改「${editing.title}」` : '修改内容'}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setEditing(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || editLoading}
              onClick={() => void saveEditor()}
            >
              {busy ? '保存中…' : '保存修改'}
            </button>
          </>
        }
      >
        {editLoading ? (
          <Spinner label="正在加载内容" />
        ) : (
          <div className="shelf-admin-edit">
            {editing?.kind === 'book' ? (
              <>
                <div className="field">
                  <span className="field__label">作品标题</span>
                  <input
                    className="input"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <span className="field__label">作品简介</span>
                  <textarea
                    className="textarea"
                    rows={4}
                    value={editIntro}
                    onChange={(e) => setEditIntro(e.target.value)}
                  />
                </div>
                <div className="field">
                  <span className="field__label">书架分类</span>
                  <select
                    className="input"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                  >
                    {SHELF_CATEGORIES.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <p className="field__hint">分类由管理员设置，作者标签只显示在作品简介里。</p>
                </div>
              </>
            ) : null}
            {editChapters.map((chapter, index) => {
              if (editing?.chapterId && chapter.id !== editing.chapterId) return null
              return (
                <div key={chapter.id} className="shelf-admin-edit__chapter">
                  <div className="field">
                    <span className="field__label">
                      章节标题
                      {editing?.kind === 'book' ? (
                        <span className="shelf-admin-order">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => moveChapter(index, -1)}
                          >
                            上移
                          </button>
                          <button
                            type="button"
                            disabled={index === editChapters.length - 1}
                            onClick={() => moveChapter(index, 1)}
                          >
                            下移
                          </button>
                        </span>
                      ) : null}
                    </span>
                    <input
                      className="input"
                      value={chapter.title}
                      onChange={(e) => setChapterField(index, { title: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <span className="field__label">章节正文</span>
                    <textarea
                      className="textarea shelf-admin-edit__body"
                      value={chapter.content}
                      onChange={(e) => setChapterField(index, { content: e.target.value })}
                    />
                  </div>
                </div>
              )
            })}
            <p className="field__hint">保存后修改会同步到作品，并通知原作者。</p>
          </div>
        )}
      </Sheet>
    </>
  )
}
