import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent,
  type UIEvent,
} from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { Icon } from '../../components/Icon'
import { EmptyState, Segmented, Sheet, Avatar } from '../../components/ui'
import { Slider } from '../../components/Slider'
import { ReportButton } from '../../components/ReportButton'
import { MutualBadge } from '../../components/MutualBadge'
import { RichText } from '../../components/RichText'
import { MentionField } from '../../components/MentionField'
import { Spinner } from '../../components/PullToRefresh'
import {
  api,
  type ShelfChapterDetail,
  type ShelfComment,
} from '../../lib/api'
import {
  DEFAULT_READER,
  loadReaderSettings,
  percentOf,
  saveReaderSettings,
  type ReaderFont,
  type ReaderSettings,
  type ReaderTheme,
} from '../../lib/shelf'
import { relativeDay } from '../../lib/format'
import { useBookshelfVote } from '../../hooks/useBookshelfVote'
import { useIsTablet, useMediaQuery } from '../../hooks/useMediaQuery'
import { CommentImage, CommentImagePicker } from '../../components/CommentImage'

const PAGE_GAP = 0
const SPREAD_GAP = 40

const THEMES: Array<{ value: ReaderTheme; label: string }> = [
  { value: 'paper', label: '纸白' },
  { value: 'sepia', label: '米黄' },
  { value: 'green', label: '护眼' },
  { value: 'night', label: '夜间' },
]

const FONTS: Array<{ value: ReaderFont; label: string }> = [
  { value: 'system', label: '默认' },
  { value: 'serif', label: '宋体' },
  { value: 'kai', label: '楷体' },
]

const FONT_STACKS: Record<ReaderFont, string> = {
  system: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif',
  serif: '"Songti SC", "STSong", "SimSun", "Noto Serif SC", "Source Han Serif SC", serif',
  kai: '"Kaiti SC", "KaiTi", "STKaiti", "BiauKai", "Noto Serif SC", serif',
}

function Paragraphs({ text }: { text: string }) {
  const parts = useMemo(
    () =>
      text
        .replace(/\r\n/g, '\n')
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean),
    [text],
  )
  if (parts.length === 0) return <p className="reader__empty">这一章还没有正文。</p>
  return (
    <>
      {parts.map((p, i) => (
        <p key={i} className="reader__p">
          {p}
        </p>
      ))}
    </>
  )
}

export function Reader() {
  const { id = '', chapterId = '' } = useParams()
  const { account, mode: appMode, toast } = useApp()
  const isTablet = useIsTablet()
  const useSpread = useMediaQuery('(orientation: landscape) and (min-width: 900px)')
  const navigate = useNavigate()

  const [chapter, setChapter] = useState<ShelfChapterDetail | null>(null)
  const [comments, setComments] = useState<ShelfComment[]>([])
  const [commentText, setCommentText] = useState('')
  const [commentImage, setCommentImage] = useState<string | null>(null)
  const [commentOpen, setCommentOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [settings, setSettings] = useState<ReaderSettings>(() => loadReaderSettings())
  const [liked, setLiked] = useState(false)
  const [likeCount, setLikeCount] = useState(0)
  const bookshelfVote = useBookshelfVote(id)
  const [percent, setPercent] = useState(0)
  const [page, setPage] = useState(0)
  const [pages, setPages] = useState(1)
  const [pageWidth, setPageWidth] = useState(0)
  const [pageTurn, setPageTurn] = useState<{
    key: number
    direction: 1 | -1
    page: number
    side: 'full' | 'left' | 'right'
    html: string
  } | null>(null)
  const pageTurnTimer = useRef<number | null>(null)

  const clipRef = useRef<HTMLDivElement | null>(null)
  const flowRef = useRef<HTMLElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const latestPercent = useRef(0)
  const savedPercent = useRef(0)
  const restoreRef = useRef<number | null>(null)

  useEffect(() => {
    saveReaderSettings(settings)
  }, [settings])

  const loadComments = useCallback(async () => {
    try {
      const res = await api.shelfComments(id, chapterId)
      setComments(res?.comments ?? [])
    } catch {
      setComments([])
    }
  }, [id, chapterId])

  useEffect(() => {
    let alive = true
    async function load() {
      if (appMode !== 'online') {
        setError('要联网才能阅读')
        setLoading(false)
        return
      }
      setLoading(true)
      try {
        const [ch, det] = await Promise.all([
          api.shelfChapter(id, chapterId),
          api.shelfNovel(id).catch(() => null),
        ])
        if (!alive) return
        setChapter(ch)
        setLiked(Boolean(ch.liked))
        setLikeCount(Number(ch.likeCount ?? 0))
        setError('')
        setPage(0)
        const stored =
          det?.progress && det.progress.chapterId === chapterId ? det.progress.percent : 0
        restoreRef.current = stored
        latestPercent.current = stored
        savedPercent.current = stored
        setPercent(stored)
      } catch (err) {
        if (!alive) return
        setChapter(null)
        setError(err instanceof Error ? err.message : '这一章打不开')
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [id, chapterId, appMode])

  useEffect(() => {
    void loadComments()
  }, [loadComments])

  /* ---------------- 进度上报 ---------------- */

  const report = useCallback((value: number) => {
    const next = percentOf(value)
    latestPercent.current = next
    setPercent(next)
  }, [])

  useEffect(() => {
    if (!chapter) return
    const timer = window.setInterval(() => {
      if (Math.abs(latestPercent.current - savedPercent.current) < 1) return
      const value = latestPercent.current
      savedPercent.current = value
      void api.shelfProgress(id, chapter.chapter.id, value).catch(() => {})
    }, 5000)
    return () => {
      window.clearInterval(timer)
      if (Math.abs(latestPercent.current - savedPercent.current) >= 1) {
        void api.shelfProgress(id, chapter.chapter.id, latestPercent.current).catch(() => {})
      }
    }
  }, [id, chapter])

  /* ---------------- 分页测量 ---------------- */

  useEffect(() => {
    if (settings.mode !== 'page' || !chapter) return
    const measure = () => {
      const clip = clipRef.current
      const flow = flowRef.current
      if (!clip || !flow) return
      const contentWidth = clip.clientWidth - settings.pagePadding * 2
      const width = Math.max(
        200,
        useSpread ? Math.floor((contentWidth - SPREAD_GAP) / 2) : contentWidth,
      )
      const gap = useSpread ? SPREAD_GAP : PAGE_GAP
      setPageWidth(width)
      const total = flow.scrollWidth
      const count = Math.max(1, Math.round((total + gap) / (width + gap)))
      setPages(count)
      setPage((prev) => {
        const next = Math.min(prev, count - 1)
        return useSpread ? Math.floor(next / 2) * 2 : next
      })
    }
    const timer = window.setTimeout(measure, 80)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (ro && clipRef.current) ro.observe(clipRef.current)
    if (ro && flowRef.current) ro.observe(flowRef.current)
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [
    settings.mode,
    settings.fontSize,
    settings.lineHeight,
    settings.theme,
    settings.fontFamily,
    settings.paragraphGap,
    settings.indent,
    settings.pagePadding,
    useSpread,
    pageWidth,
    chapter,
  ])

  // 恢复上次位置：滚动模式按比例，翻页模式按页
  useEffect(() => {
    if (settings.mode === 'scroll') {
      const el = scrollRef.current
      if (!el || !chapter || restoreRef.current === null) return
      const value = restoreRef.current
      restoreRef.current = null
      requestAnimationFrame(() => {
        const max = el.scrollHeight - el.clientHeight
        if (max > 0 && value > 0) el.scrollTop = (value / 100) * max
      })
    } else {
      if (!chapter || pages <= 1 || restoreRef.current === null) return
      const value = restoreRef.current
      restoreRef.current = null
      if (value > 0) {
        const next = Math.min(pages - 1, Math.floor((value / 100) * pages))
        setPage(useSpread ? Math.floor(next / 2) * 2 : next)
      }
    }
  }, [settings.mode, chapter, pages, useSpread])

  useEffect(() => {
    if (settings.mode !== 'page' || pages <= 1) return
    report((page / (pages - 1)) * 100)
  }, [page, pages, settings.mode, report])

  /* ---------------- 翻页 ---------------- */

  const goChapter = useCallback(
    (next: string | null) => {
      if (!next) {
        toast('已经是最后一章了')
        return
      }
      navigate(`/shelf/${id}/read/${next}`)
    },
    [id, navigate, toast],
  )

  const turnPage = useCallback(
    (delta: number): boolean => {
      if (settings.mode !== 'page') return false
      const step = useSpread ? 2 : 1
      if (delta > 0 && page + step >= pages) {
        goChapter(chapter?.nextId ?? null)
        return true
      }
      if (delta < 0 && page <= 0) {
        goChapter(chapter?.prevId ?? null)
        return true
      }
      const oldHtml = flowRef.current?.innerHTML ?? ''
      const side = useSpread ? (delta > 0 ? 'right' : 'left') : 'full'
      const overlayPage = useSpread && delta > 0 ? page + 1 : page
      setPage((prev) => {
        const next = Math.max(0, Math.min(pages - 1, prev + delta * step))
        return useSpread ? Math.floor(next / 2) * 2 : next
      })
      setPageTurn({
        key: Date.now(),
        direction: delta > 0 ? 1 : -1,
        page: overlayPage,
        side,
        html: oldHtml,
      })
      if (pageTurnTimer.current) window.clearTimeout(pageTurnTimer.current)
      pageTurnTimer.current = window.setTimeout(() => setPageTurn(null), 430)
      return true
    },
    [settings.mode, page, pages, chapter, goChapter, useSpread],
  )

  useEffect(() => {
    return () => {
      if (pageTurnTimer.current) window.clearTimeout(pageTurnTimer.current)
    }
  }, [])

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget
    const max = el.scrollHeight - el.clientHeight
    report(max > 0 ? (el.scrollTop / max) * 100 : 0)
  }

  // 自动翻页
  useEffect(() => {
    // 打开阅读设置时暂停自动翻页，避免用户在设置时错过内容
    if (!settings.auto || !chapter || settingsOpen) return
    const timer = window.setInterval(() => {
      if (settings.mode === 'page') {
        turnPage(1)
      } else {
        const el = scrollRef.current
        if (!el) return
        const max = el.scrollHeight - el.clientHeight
        if (el.scrollTop >= max - 4) {
          goChapter(chapter.nextId ?? null)
        } else {
          el.scrollBy({ top: el.clientHeight * 0.85, behavior: 'smooth' })
        }
      }
    }, settings.autoInterval * 1000)
    return () => window.clearInterval(timer)
  }, [
    settings.auto,
    settings.autoInterval,
    settings.mode,
    settingsOpen,
    chapter,
    turnPage,
    goChapter,
  ])

  // 键盘 / 滑动
  useEffect(() => {
    if (settings.mode !== 'page' || !chapter) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault()
        turnPage(1)
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        turnPage(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settings.mode, chapter, turnPage])

  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e: TouchEvent) => {
    if (settings.mode !== 'page' || !touch.current) return
    const t = e.changedTouches[0]
    const dx = t.clientX - touch.current.x
    const dy = t.clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)) turnPage(dx < 0 ? 1 : -1)
  }

  /* ---------------- 评论 ---------------- */

  const toggleChapterLike = async () => {
    if (!account) {
      toast('登录后才能点赞', 'error')
      return
    }
    if (!account.verified && account.role !== 'admin' && account.role !== 'superadmin') {
      toast('需要认证后才能点赞', 'error')
      return
    }
    try {
      const res = await api.shelfLikeChapter(id, chapterId)
      setLiked(res.liked)
      setLikeCount(res.count)
    } catch (err) {
      toast(err instanceof Error ? err.message : '点赞失败', 'error')
    }
  }

  const voteForChapter = async () => {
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

  const sendComment = async () => {
    if (!account) {
      toast('登录后才能评论', 'error')
      return
    }
    if (!account.verified && account.role !== 'admin' && account.role !== 'superadmin') {
      toast('需要认证后才能评论', 'error')
      return
    }
    const text = commentText.trim()
    if (!text && !commentImage) return
    try {
      await api.shelfComment(id, chapterId, text, commentImage ?? undefined)
      setCommentText('')
      setCommentImage(null)
      await loadComments()
      toast('评论已发出')
    } catch (err) {
      toast(err instanceof Error ? err.message : '评论失败', 'error')
    }
  }

  const patchSettings = (patch: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }

  const resetSettings = () => {
    setSettings({ ...DEFAULT_READER })
  }

  const pageGap = useSpread ? SPREAD_GAP : PAGE_GAP
  const flowWidth = useSpread ? pageWidth * 2 + SPREAD_GAP : pageWidth
  const pageLabel = useSpread
    ? `${page + 1}–${Math.min(page + 2, pages)} / ${pages}`
    : `${page + 1} / ${pages}`

  const style = {
    fontFamily: FONT_STACKS[settings.fontFamily],
    '--reader-font-size': `${settings.fontSize}px`,
    '--reader-line-height': String(settings.lineHeight),
    '--reader-paragraph-gap': `${settings.paragraphGap}em`,
    '--reader-indent': settings.indent ? '2em' : '0em',
    '--reader-side-pad': `${settings.pagePadding}px`,
  } as CSSProperties

  if (loading) {
    return (
      <div className="reader">
        <Spinner label="正在打开这一章" />
      </div>
    )
  }

  if (!chapter) {
    return (
      <div className="reader reader--plain" data-no-refresh>
        <NavBarlessBack />
        <EmptyState
          icon="book"
          title={error.includes('不在了') ? '这一章不在了' : '暂时打不开'}
          desc={error || '换一章试试。'}
          action={
            <Link to={`/shelf/${id}`} className="btn btn--ghost" style={{ marginTop: 10 }}>
              回作品页
            </Link>
          }
        />
      </div>
    )
  }

  const body = (
    <>
      <h1 className="reader__chapter-title">{chapter.chapter.title}</h1>
      <p className="reader__chapter-meta">
        {chapter.novel.title}
        {chapter.chapter.wordCount ? ` · ${chapter.chapter.wordCount} 字` : ''}
        {chapter.chapter.status !== 'published' ? ' · 未发布预览' : ''}
      </p>
      <Paragraphs text={chapter.chapter.content ?? ''} />
      <div className="reader__end">本章完</div>
      <div className="reader__chapter-nav">
        <button
          type="button"
          disabled={!chapter.prevId}
          onClick={() => goChapter(chapter.prevId)}
        >
          上一章
        </button>
        <button
          type="button"
          disabled={!chapter.nextId}
          onClick={() => goChapter(chapter.nextId)}
        >
          下一章
        </button>
      </div>
      <div className="reader__end-actions">
        <button
          type="button"
          className={`reader-like${liked ? ' reader-like--on' : ''}`}
          onClick={() => void toggleChapterLike()}
          aria-pressed={liked}
        >
          <Icon name="heart" size={17} />
          {liked ? '已点赞' : '点赞'} · {likeCount}
        </button>
        {bookshelfVote.vote ? (
          <button
            type="button"
            className="reader-like"
            onClick={() => void voteForChapter()}
          >
            <Icon name="check" size={17} />
            投票给他
            {bookshelfVote.balance > 0 ? ` · ${bookshelfVote.balance} 票` : ''}
          </button>
        ) : null}
      </div>
    </>
  )

  return (
    <div
      className={`reader reader--${settings.theme} reader--${settings.mode} reader--font-${settings.fontFamily}${isTablet ? ' reader--tablet' : ''}${useSpread ? ' reader--spread' : ''}`}
      style={style}
      data-no-refresh
    >
      <header className="reader__bar">
        <button type="button" className="reader__icon" aria-label="返回作品" onClick={() => navigate(`/shelf/${id}`)}>
          <Icon name="chevron-left" size={24} />
        </button>
        <span className="reader__bar-title clamp-1">{chapter.novel.title}</span>
        <button
          type="button"
          className="reader__icon"
          aria-label="阅读设置"
          onClick={() => setSettingsOpen(true)}
        >
          <Icon name="gear" size={20} />
        </button>
      </header>

      {settings.mode === 'scroll' ? (
        <div className="reader__scroll" ref={scrollRef} onScroll={onScroll}>
          <article className="reader__article">{body}</article>
        </div>
      ) : (
        <div className="reader__stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <button
            type="button"
            className="reader__zone reader__zone--left"
            aria-label="上一页"
            onClick={() => turnPage(-1)}
          />
          <div className="reader__clip" ref={clipRef}>
            <div className="reader__page">
              <article
                className="reader__article reader__flow"
                ref={flowRef}
                style={{
                  columnWidth: pageWidth ? `${pageWidth}px` : undefined,
                  columnGap: `${pageGap}px`,
                  width: pageWidth ? `${flowWidth}px` : '100%',
                  transform: `translateX(-${page * (pageWidth + pageGap)}px)`,
                }}
              >
                {body}
              </article>
            </div>
            {pageTurn?.html ? (
              <div
                key={pageTurn.key}
                className={`reader__turn-layer reader__turn-layer--${
                  pageTurn.direction > 0 ? 'next' : 'prev'
                }${
                  pageTurn.side === 'left'
                    ? ' reader__turn-layer--left'
                    : pageTurn.side === 'right'
                      ? ' reader__turn-layer--right'
                      : ''
                }`}
                aria-hidden="true"
              >
                <article
                  className="reader__article reader__flow"
                  style={{
                    columnWidth: pageWidth ? `${pageWidth}px` : undefined,
                    columnGap: `${pageGap}px`,
                    width: pageWidth ? `${flowWidth}px` : '100%',
                    transform: `translateX(-${pageTurn.page * (pageWidth + pageGap)}px)`,
                  }}
                  dangerouslySetInnerHTML={{ __html: pageTurn.html }}
                />
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className="reader__zone reader__zone--right"
            aria-label="下一页"
            onClick={() => turnPage(1)}
          />
        </div>
      )}

      <div className="reader__tools">
        <button type="button" className="reader__tool" onClick={() => setCommentOpen(true)}>
          <Icon name="message" size={17} /> 评论 {comments.length}
        </button>
        <button type="button" className="reader__tool" onClick={() => setSettingsOpen(true)}>
          <Icon name="gear" size={17} /> 阅读设置
        </button>
        <ReportButton
          targetType="chapter"
          targetId={chapter.chapter.id}
          authorId={chapter.novel.authorId}
          className="reader__tool"
          label="举报"
        />
      </div>

      <footer className="reader__foot">
        <button
          type="button"
          className="reader__foot-btn"
          disabled={!chapter.prevId}
          onClick={() => goChapter(chapter.prevId)}
        >
          上一章
        </button>
        <div className="reader__foot-mid">
          {settings.mode === 'page' ? (
            <span className="reader__pager">{pageLabel}</span>
          ) : (
            <span className="reader__pager">{percentOf(percent)}%</span>
          )}
          <span className="reader__progress">
            <span style={{ width: `${percent}%` }} />
          </span>
        </div>
        <button
          type="button"
          className="reader__foot-btn"
          disabled={!chapter.nextId}
          onClick={() => goChapter(chapter.nextId)}
        >
          下一章
        </button>
      </footer>

      <div
        className="reader__dim"
        style={{ opacity: Math.max(0, 1 - settings.brightness) }}
        aria-hidden="true"
      />

      <Sheet open={settingsOpen} title="阅读设置" onClose={() => setSettingsOpen(false)}>
        <div className="reader-settings">
          <div className="field">
            <span className="field__label">翻页方式</span>
            <Segmented<'scroll' | 'page'>
              label="翻页方式"
              value={settings.mode}
              onChange={(v) => patchSettings({ mode: v })}
              options={[
                { value: 'scroll', label: '滚动' },
                { value: 'page', label: '翻页' },
              ]}
            />
          </div>

          <div className="field">
            <span className="field__label">字体</span>
            <div className="chips">
              {FONTS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  className={`reader-font reader-font--${f.value}${
                    settings.fontFamily === f.value ? ' reader-font--on' : ''
                  }`}
                  aria-pressed={settings.fontFamily === f.value}
                  onClick={() => patchSettings({ fontFamily: f.value })}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field__label">背景</span>
            <div className="chips">
              {THEMES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  className={`reader-theme reader-theme--${t.value}${
                    settings.theme === t.value ? ' reader-theme--on' : ''
                  }`}
                  aria-pressed={settings.theme === t.value}
                  onClick={() => patchSettings({ theme: t.value })}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field__label">字号 · {settings.fontSize}px</span>
            <Slider
              label="字号"
              min={14}
              max={28}
              step={1}
              value={settings.fontSize}
              onChange={(v) => patchSettings({ fontSize: v })}
            />
          </div>

          <div className="field">
            <span className="field__label">行高 · {settings.lineHeight.toFixed(1)}</span>
            <Slider
              label="行高"
              min={1.4}
              max={2.4}
              step={0.1}
              value={settings.lineHeight}
              onChange={(v) => patchSettings({ lineHeight: Number(v.toFixed(1)) })}
            />
          </div>

          <div className="field">
            <span className="field__label">段间距 · {settings.paragraphGap.toFixed(1)}</span>
            <Slider
              label="段间距"
              min={0.4}
              max={1.6}
              step={0.1}
              value={settings.paragraphGap}
              onChange={(v) => patchSettings({ paragraphGap: Number(v.toFixed(1)) })}
            />
          </div>

          <div className="field">
            <span className="field__label">首行缩进</span>
            <button
              type="button"
              className={`btn ${settings.indent ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => patchSettings({ indent: !settings.indent })}
            >
              {settings.indent ? '已开启' : '关闭'}
            </button>
          </div>

          <div className="field">
            <span className="field__label">页边距 · {settings.pagePadding}px</span>
            <Slider
              label="页边距"
              min={16}
              max={48}
              step={2}
              value={settings.pagePadding}
              onChange={(v) => patchSettings({ pagePadding: v })}
            />
          </div>

          <div className="field">
            <span className="field__label">亮度 · {Math.round(settings.brightness * 100)}%</span>
            <Slider
              label="亮度"
              min={0.5}
              max={1}
              step={0.05}
              value={settings.brightness}
              onChange={(v) => patchSettings({ brightness: Number(v.toFixed(2)) })}
            />
          </div>

          <div className="field">
            <span className="field__label">自动翻页</span>
            <div className="row gap-2">
              <button
                type="button"
                className={`btn ${settings.auto ? 'btn--primary' : 'btn--ghost'}`}
                onClick={() => patchSettings({ auto: !settings.auto })}
              >
                {settings.auto ? `已开启 · 每 ${settings.autoInterval} 秒` : '开启'}
              </button>
              <button type="button" className="btn btn--ghost" onClick={resetSettings}>
                恢复默认
              </button>
            </div>
            {settings.auto ? (
              <div className="field">
                <span className="field__label">自动翻页间隔 · {settings.autoInterval} 秒</span>
                <Slider
                  label="自动翻页间隔"
                  min={5}
                  max={60}
                  step={5}
                  value={settings.autoInterval}
                  onChange={(v) => patchSettings({ autoInterval: v })}
                />
                <p className="field__hint">
                  自动翻页只在阅读页有效，退出后自动停止。
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </Sheet>

      <Sheet open={commentOpen} title={`章节评论 · ${comments.length}`} onClose={() => setCommentOpen(false)}>
        <div className="reader-comments">
          {comments.length === 0 ? (
            <p className="t-caption faint">还没有人评论，来说两句。</p>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="reader-comment">
                <Avatar name={c.author} src={c.avatar} size={32} frame={c.avatarFrame} />
                <div className="grow">
                  <div className="reader-comment__head">
                    <span>{c.author}</span>
                    {c.mutual ? <MutualBadge /> : null}
                    <span className="t-tag faint">{relativeDay(c.createdAt)}</span>
                  </div>
                  <p className="reader-comment__body">
                    <RichText text={c.body} mentions={c.mentions} />
                  </p>
                  <CommentImage src={c.image} />
                  {!c.mine ? (
                    <ReportButton
                      targetType="chapter_comment"
                      targetId={c.id}
                      className="linklike"
                      label="举报"
                    />
                  ) : null}
                </div>
              </div>
            ))
          )}
          <div className="reader-comment__form">
            <MentionField
              className="textarea"
              rows={3}
              value={commentText}
              placeholder={account ? '说说这一章… 输入 @ 可以选择要提醒的成员' : '登录后才能评论'}
              disabled={!account}
              onChange={setCommentText}
            />
            <CommentImagePicker value={commentImage} onChange={setCommentImage} />
            <button
              type="button"
              className="btn btn--primary btn--block"
              disabled={!account || (!commentText.trim() && !commentImage)}
              onClick={() => void sendComment()}
            >
              发送
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  )
}

function NavBarlessBack() {
  const navigate = useNavigate()
  return (
    <div className="reader__plain-head">
      <button type="button" className="reader__icon" aria-label="返回" onClick={() => navigate(-1)}>
        <Icon name="chevron-left" size={24} />
      </button>
    </div>
  )
}
