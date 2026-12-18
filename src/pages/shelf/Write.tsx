import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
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
import {
  api,
  ApiError,
  type ShelfChapter,
  type ShelfDetail,
  type ShelfVisibility,
} from '../../lib/api'
import { formatWords, novelCoverUrl, statusText, SHELF_CATEGORIES } from '../../lib/shelf'
import { parseDocx, type DocxChapter } from '../../lib/docx'
import { ImageCropper } from '../../components/ImageCropper'

type EditingChapter = {
  mode: 'new' | 'edit'
  chapter?: ShelfChapter
}

type AgreementAction =
  | { kind: 'novel' }
  | { kind: 'chapter'; chapter: ShelfChapter }

type AgreementState = {
  accepted: Record<string, boolean>
  version: string
}

type PreviewChapter = DocxChapter & { enabled: boolean }

export function WriteNovel() {
  const { id = '' } = useParams()
  const { toast, mode, account } = useApp()
  const isAdmin = account?.role === 'admin' || account?.role === 'superadmin'
  const navigate = useNavigate()
  const confirm = useConfirm()

  const [data, setData] = useState<ShelfDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reviewMode, setReviewMode] = useState<'book' | 'chapter'>('book')
  const [moderation, setModeration] = useState<'on' | 'off'>('on')

  const [title, setTitle] = useState('')
  const [intro, setIntro] = useState('')
  const [category, setCategory] = useState('其他')
  const [tagText, setTagText] = useState('')
  const [visibility, setVisibility] = useState<ShelfVisibility>('public')
  const [savingMeta, setSavingMeta] = useState(false)

  const [editing, setEditing] = useState<EditingChapter | null>(null)
  const [chapterTitle, setChapterTitle] = useState('')
  const [chapterContent, setChapterContent] = useState('')
  const [loadingChapter, setLoadingChapter] = useState(false)
  const [savingChapter, setSavingChapter] = useState(false)
  const [busy, setBusy] = useState(false)
  const [agreement, setAgreement] = useState<AgreementState | null>(null)
  const [agreementOpen, setAgreementOpen] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [agreementBusy, setAgreementBusy] = useState(false)
  const [pendingAction, setPendingAction] = useState<AgreementAction | null>(null)

  const [importing, setImporting] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importChapters, setImportChapters] = useState<PreviewChapter[]>([])
  const [importSaving, setImportSaving] = useState(false)
  const [importDone, setImportDone] = useState(0)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const chapterEditorRef = useRef<HTMLTextAreaElement | null>(null)
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverCropFile, setCoverCropFile] = useState<File | null>(null)

  const load = useCallback(async () => {
    if (mode !== 'online') {
      setLoading(false)
      return
    }
    try {
      const [res, settings, agreements] = await Promise.all([
        api.shelfNovel(id),
        api.settings().catch(() => null),
        api.agreementStatus().catch(() => null),
      ])
      if (agreements) setAgreement(agreements)
      if (!res.owner) {
        setError('只能管理自己的作品')
        setData(null)
      } else {
        setData(res)
        setTitle(res.novel.title)
        setIntro(res.novel.intro)
        setCategory(res.novel.category || '其他')
        setTagText(res.novel.tags.join('，'))
        setVisibility(res.novel.visibility)
        setError('')
      }
      if (settings) {
        setReviewMode(settings.novelReviewMode === 'chapter' ? 'chapter' : 'book')
        setModeration(settings.novelModeration === 'off' ? 'off' : 'on')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [id, mode])

  useEffect(() => {
    void load()
  }, [load])

  const wordCount = useMemo(() => chapterContent.replace(/\s+/g, '').length, [chapterContent])

  const pickCover = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast('请选择图片文件', 'error')
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      toast('图片超过 12MB，换一张小一点的', 'error')
      return
    }
    setCoverCropFile(file)
  }

  const saveCover = async (dataUrl: string) => {
    setCoverCropFile(null)
    setCoverBusy(true)
    try {
      const content = dataUrl.split(',')[1] ?? ''
      await api.uploadNovelCover(id, {
        name: 'cover.jpg',
        mime: 'image/jpeg',
        content,
      })
      toast('封面已更新')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '封面上传失败', 'error')
    } finally {
      setCoverBusy(false)
    }
  }

  const removeCover = async () => {
    setCoverBusy(true)
    try {
      await api.removeNovelCover(id)
      toast('已恢复自动封面')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setCoverBusy(false)
    }
  }

  const editChapterContent = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const el = event.currentTarget
    setChapterContent(el.value)
    // 在文末继续写时自动跟到最新一行；在中间修改时不要抢滚动位置
    if (el.selectionStart >= el.value.length - 1) {
      requestAnimationFrame(() => {
        const editor = chapterEditorRef.current
        if (editor) editor.scrollTop = editor.scrollHeight
      })
    }
  }

  const saveMeta = async () => {
    if (!title.trim()) {
      toast('书名不能为空', 'error')
      return
    }
    setSavingMeta(true)
    try {
      const tags = tagText
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 5)
      await api.shelfUpdateNovel(id, {
        title: title.trim(),
        intro: intro.trim(),
        ...(isAdmin ? { category } : {}),
        tags,
        visibility,
      })
      toast('已保存')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setSavingMeta(false)
    }
  }

  const acceptedAgreements = Boolean(
    agreement?.accepted.bookshelf_author && agreement?.accepted.privacy,
  )

  const askAgreement = (action: AgreementAction) => {
    setPendingAction(action)
    setAgreed(false)
    setAgreementOpen(true)
  }

  const needAgreement = (err: unknown): boolean =>
    err instanceof ApiError &&
    err.status === 403 &&
    (err.data as { code?: string } | null)?.code === 'need_agreement'

  const doSubmitNovel = async () => {
    if (!data) return
    if (data.chapters.length === 0) {
      toast('至少写一章再提交', 'error')
      return
    }
    const ok = await confirm({
      title: '提交整本？',
      message:
        moderation === 'off'
          ? '当前未开启审核，提交后会直接发布。'
          : '提交后进入审核队列，审核期间作品不会出现在书架。',
      confirmText: moderation === 'off' ? '发布' : '提交审核',
    })
    if (!ok) return
    try {
      const res = await api.shelfSubmitNovel(id)
      toast(res.status === 'published' ? '已发布' : '已提交审核')
      await load()
    } catch (err) {
      if (needAgreement(err)) {
        askAgreement({ kind: 'novel' })
        return
      }
      toast(err instanceof Error ? err.message : '提交失败', 'error')
    }
  }

  const submitNovel = async () => {
    if (!acceptedAgreements) {
      askAgreement({ kind: 'novel' })
      return
    }
    await doSubmitNovel()
  }

  const acceptAndContinue = async () => {
    setAgreementBusy(true)
    try {
      const res = await api.acceptAgreements(['bookshelf_author', 'privacy'])
      setAgreement(res)
      setAgreementOpen(false)
      const action = pendingAction
      setPendingAction(null)
      if (action?.kind === 'novel') await doSubmitNovel()
      else if (action?.kind === 'chapter') await doSubmitChapter(action.chapter)
    } catch (err) {
      toast(err instanceof Error ? err.message : '协议保存失败', 'error')
    } finally {
      setAgreementBusy(false)
    }
  }

  const removeNovel = async () => {
    if (!data) return
    const ok = await confirm({
      title: `删除《${data.novel.title}》？`,
      message: '章节、评论、点赞和收藏都会一起清掉，删了不能恢复。',
      confirmText: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      await api.shelfDeleteNovel(id)
      toast('已删除')
      navigate('/shelf/mine')
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    }
  }

  const openNewChapter = () => {
    setEditing({ mode: 'new' })
    setChapterTitle('')
    setChapterContent('')
  }

  const pickWordFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      const chapters = await parseDocx(file)
      setImportChapters(chapters.map((chapter) => ({ ...chapter, enabled: true })))
      setImportDone(0)
      setImportOpen(true)
      toast(`识别到 ${chapters.length} 章，请确认后再导入`)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Word 解析失败', 'error')
    } finally {
      setImporting(false)
    }
  }

  const patchImportChapter = (index: number, patch: Partial<PreviewChapter>) => {
    setImportChapters((prev) =>
      prev.map((chapter, i) => (i === index ? { ...chapter, ...patch } : chapter)),
    )
  }

  const moveImportChapter = (index: number, delta: number) => {
    setImportChapters((prev) => {
      const next = [...prev]
      const target = index + delta
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const removeImportChapter = (index: number) => {
    setImportChapters((prev) => prev.filter((_, i) => i !== index))
  }

  const importWordChapters = async () => {
    const chapters = importChapters.filter(
      (chapter) => chapter.enabled && (chapter.title.trim() || chapter.content.trim()),
    )
    if (chapters.length === 0) {
      toast('至少选择一章再导入', 'error')
      return
    }
    setImportSaving(true)
    setImportDone(0)
    try {
      for (let i = 0; i < chapters.length; i += 1) {
        const chapter = chapters[i]
        await api.shelfCreateChapter(id, {
          title: chapter.title.trim() || `第 ${i + 1} 章`,
          content: chapter.content,
        })
        setImportDone(i + 1)
      }
      toast(`已导入 ${chapters.length} 章`)
      setImportOpen(false)
      setImportChapters([])
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入失败', 'error')
      await load()
    } finally {
      setImportSaving(false)
    }
  }

  const openEditChapter = async (chapter: ShelfChapter) => {
    setEditing({ mode: 'edit', chapter })
    setChapterTitle(chapter.title)
    setChapterContent(chapter.content ?? '')
    setLoadingChapter(true)
    try {
      const res = await api.shelfChapter(id, chapter.id)
      setChapterContent(res.chapter.content ?? '')
    } catch (err) {
      toast(err instanceof Error ? err.message : '章节内容加载失败', 'error')
    } finally {
      setLoadingChapter(false)
    }
  }

  const saveChapter = async () => {
    if (!editing) return
    if (!chapterTitle.trim()) {
      toast('给这一章起个标题', 'error')
      return
    }
    setSavingChapter(true)
    try {
      if (editing.mode === 'new') {
        await api.shelfCreateChapter(id, {
          title: chapterTitle.trim(),
          content: chapterContent,
        })
        toast('章节已添加')
      } else if (editing.chapter) {
        const res = await api.shelfUpdateChapter(id, editing.chapter.id, {
          title: chapterTitle.trim(),
          content: chapterContent,
        })
        toast(
          res.status === 'pending'
            ? '已保存，发布中的章节会重新进入审核'
            : '章节已保存',
        )
      }
      setEditing(null)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setSavingChapter(false)
    }
  }

  const doSubmitChapter = async (chapter: ShelfChapter) => {
    try {
      const res = await api.shelfSubmitChapter(id, chapter.id)
      toast(res.status === 'published' ? '章节已发布' : '章节已提交审核')
      await load()
    } catch (err) {
      if (needAgreement(err)) {
        askAgreement({ kind: 'chapter', chapter })
        return
      }
      toast(err instanceof Error ? err.message : '提交失败', 'error')
    }
  }

  const submitChapter = async (chapter: ShelfChapter) => {
    if (!acceptedAgreements) {
      askAgreement({ kind: 'chapter', chapter })
      return
    }
    await doSubmitChapter(chapter)
  }

  const removeChapter = async (chapter: ShelfChapter) => {
    const ok = await confirm({
      title: `删除「${chapter.title}」？`,
      message: '这一章的评论也会一起删掉。',
      confirmText: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      await api.shelfDeleteChapter(id, chapter.id)
      toast('已删除')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    }
  }

  const moveChapter = async (index: number, delta: number) => {
    if (!data) return
    const target = index + delta
    if (target < 0 || target >= data.chapters.length) return
    const ids = data.chapters.map((c) => c.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    setBusy(true)
    try {
      await api.shelfOrderChapters(id, ids)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '排序失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <RequireAuth>
        <NavBar title="作品管理" back />
        <Spinner label="正在加载作品" />
      </RequireAuth>
    )
  }

  if (!data) {
    return (
      <RequireAuth>
        <NavBar title="作品管理" back />
        <div className="page__body">
          <EmptyState icon="book" title="打不开这本作品" desc={error || '它可能已经不在了。'} />
        </div>
      </RequireAuth>
    )
  }

  const { novel, chapters } = data

  return (
    <RequireAuth>
      <NavBar
        title="作品管理"
        back
        action={
          <Link to={`/shelf/${novel.id}`} className="nav__action" aria-label="预览作品">
            <Icon name="book" size={20} />
          </Link>
        }
      />

      <div className="page__body">
        <div className="shelf-write-head">
          <div className="shelf-write-head__cover-wrap">
            <div className="shelf-write-head__cover">
              <ShelfCover
                title={novel.title}
                seed={novel.coverSeed}
                src={novelCoverUrl(novel.id, novel.hasCover, novel.coverVersion)}
              />
            </div>
            <button
              type="button"
              className="linklike"
              disabled={coverBusy}
              onClick={() => coverInputRef.current?.click()}
            >
              {coverBusy ? '处理中…' : novel.hasCover ? '更换封面' : '上传封面'}
            </button>
            {novel.hasCover ? (
              <button
                type="button"
                className="linklike faint"
                disabled={coverBusy}
                onClick={() => void removeCover()}
              >
                恢复默认
              </button>
            ) : null}
            <input
              ref={coverInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={pickCover}
            />
          </div>
          <div className="grow">
            <p className="shelf-write-head__title">{novel.title}</p>
            <p className="t-caption faint">
              {chapters.length} 章 · {formatWords(novel.wordCount)} · {novel.likes} 赞
            </p>
            <p className="shelf-write-head__status">
              <span className={`shelf-status shelf-status--${novel.status}`}>
                {statusText(novel.status)}
              </span>
              <span className="t-tag faint">
                {moderation === 'off'
                  ? '审核已关闭'
                  : reviewMode === 'chapter'
                    ? '章节审核模式'
                    : '整本审核模式'}
              </span>
            </p>
          </div>
        </div>

        {novel.reviewNote ? (
          <div className="shelf-note">
            <strong>审核意见</strong>
            <p>{novel.reviewNote}</p>
          </div>
        ) : null}

        {!acceptedAgreements ? (
          <div className="legal-gate">
            <Icon name="info" size={16} />
            <div>
              <p className="legal-gate__title">发布前需要同意原创与隐私协议</p>
              <p className="legal-gate__desc">
                书架只接受原创内容。提交前请阅读
                <Link to="/legal/bookshelf" target="_blank" rel="noreferrer">
                  《书架创作者协议》
                </Link>
                和
                <Link to="/legal/privacy" target="_blank" rel="noreferrer">
                  《隐私政策》
                </Link>
                。
              </p>
            </div>
          </div>
        ) : null}

        <section className="shelf-write-section">
          <h2 className="shelf-section-title">作品信息</h2>
          <div className="field">
            <label className="field__label" htmlFor="write-title">
              书名
            </label>
            <input
              id="write-title"
              className="input"
              value={title}
              maxLength={40}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="write-intro">
              简介
            </label>
            <textarea
              id="write-intro"
              className="textarea"
              rows={3}
              maxLength={1000}
              value={intro}
              onChange={(e) => setIntro(e.target.value)}
            />
          </div>
          {isAdmin ? (
            <div className="field">
              <label className="field__label" htmlFor="write-category">
                书架分类
              </label>
              <select
                id="write-category"
                className="input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {SHELF_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="field">
            <label className="field__label" htmlFor="write-tags">
              标签
            </label>
            <input
              id="write-tags"
              className="input"
              value={tagText}
              placeholder="校园，日常"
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
          <div className="row gap-2" style={{ marginTop: 4 }}>
            <button
              type="button"
              className="btn btn--primary grow"
              disabled={savingMeta}
              onClick={() => void saveMeta()}
            >
              {savingMeta ? '保存中…' : '保存信息'}
            </button>
            {isAdmin ? null : moderation === 'on' && reviewMode === 'chapter' ? (
              <span className="t-caption faint">逐章提交</span>
            ) : (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => void submitNovel()}
              >
                {moderation === 'off' ? '发布整本' : '提交整本'}
              </button>
            )}
          </div>
        </section>

        <section className="shelf-write-section">
          <div className="shelf-catalog__head">
            <h2 className="shelf-section-title">章节 · {chapters.length}</h2>
            <div className="row gap-2">
              <button
                type="button"
                className="linklike"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
              >
                {importing ? '解析中…' : '导入 Word'}
              </button>
              <button type="button" className="linklike" onClick={openNewChapter}>
                ＋ 添加章节
              </button>
            </div>
            <input
              ref={importInputRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              hidden
              onChange={(e) => void pickWordFile(e)}
            />
          </div>

          {chapters.length === 0 ? (
            <p className="t-caption faint" style={{ padding: '16px 0' }}>
              还没有章节，先把第一段故事写下来。
            </p>
          ) : (
            <div className="shelf-chapter-list">
              {chapters.map((chapter, index) => (
                <div key={chapter.id} className="shelf-chapter shelf-chapter--manage">
                  <button
                    type="button"
                    className="shelf-chapter__drag"
                    aria-label="上移"
                    disabled={index === 0 || busy}
                    onClick={() => void moveChapter(index, -1)}
                  >
                    <Icon name="chevron-down" size={15} className="shelf-rotate-180" />
                  </button>
                  <button
                    type="button"
                    className="shelf-chapter__drag"
                    aria-label="下移"
                    disabled={index === chapters.length - 1 || busy}
                    onClick={() => void moveChapter(index, 1)}
                  >
                    <Icon name="chevron-down" size={15} />
                  </button>
                  <button
                    type="button"
                    className="grow shelf-chapter__open"
                    onClick={() => void openEditChapter(chapter)}
                  >
                    <span className="shelf-chapter__title">{chapter.title}</span>
                    <span className="shelf-chapter__meta">
                      {formatWords(chapter.wordCount)} · {statusText(chapter.status)}
                    </span>
                  </button>
                  <div className="shelf-chapter__ops">
                    {!isAdmin &&
                    chapter.status !== 'published' &&
                    (moderation === 'off' || reviewMode === 'chapter') ? (
                      <button
                        type="button"
                        className="linklike"
                        onClick={() => void submitChapter(chapter)}
                      >
                        {moderation === 'off' ? '发布' : '提交'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="linklike linklike--danger"
                      onClick={() => void removeChapter(chapter)}
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="shelf-write-section">
          <h2 className="shelf-section-title">危险操作</h2>
          <button type="button" className="btn btn--danger btn--block" onClick={() => void removeNovel()}>
            删除整本作品
          </button>
          <p className="t-caption faint" style={{ marginTop: 10, lineHeight: 1.6 }}>
            已支持导入 .docx（按标题拆章、导入前可预览调整）；封面自定义会继续补上。
          </p>
        </section>
      </div>

      <Sheet
        open={!!editing}
        title={editing?.mode === 'new' ? '添加章节' : '编辑章节'}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setEditing(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={savingChapter || loadingChapter || !chapterTitle.trim()}
              onClick={() => void saveChapter()}
            >
              {savingChapter ? '保存中…' : '保存章节'}
            </button>
          </>
        }
      >
        <div className="field">
          <label className="field__label" htmlFor="chapter-title">
            章节标题
          </label>
          <input
            id="chapter-title"
            className="input"
            value={chapterTitle}
            maxLength={60}
            placeholder="第一章 夏日"
            onChange={(e) => setChapterTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="chapter-content">
            正文 · {wordCount} 字
          </label>
          {loadingChapter ? (
            <Spinner label="正在加载正文" />
          ) : (
            <textarea
              ref={chapterEditorRef}
              id="chapter-content"
              className="textarea shelf-editor"
              rows={14}
              value={chapterContent}
              placeholder="正文直接贴在这里，空行分段。"
              onChange={editChapterContent}
            />
          )}
        </div>
      </Sheet>

      <Sheet
        open={agreementOpen}
        title="发布前请阅读并同意"
        onClose={() => {
          setAgreementOpen(false)
          setPendingAction(null)
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setAgreementOpen(false)
                setPendingAction(null)
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!agreed || agreementBusy}
              onClick={() => void acceptAndContinue()}
            >
              {agreementBusy ? '保存中…' : '同意并继续发布'}
            </button>
          </>
        }
      >
        <div className="agreement-confirm">
          <p>
            书架只接受原创或已获授权的内容，禁止盗用、抄袭、搬运网络内容。继续发布前，请确认：
          </p>
          <div className="agreement-confirm__links">
            <Link to="/legal/bookshelf" target="_blank" rel="noreferrer">
              《YACC 书架创作者协议》
            </Link>
            <Link to="/legal/privacy" target="_blank" rel="noreferrer">
              《YACC 隐私政策》
            </Link>
          </div>
          <label className="agreement-confirm__check">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            我已阅读并同意以上协议，承诺作品为原创或已取得合法授权，不侵犯他人版权。
          </label>
        </div>
      </Sheet>

      <Sheet
        open={importOpen}
        title={`导入 Word · ${importChapters.filter((chapter) => chapter.enabled).length} 章`}
        onClose={() => {
          if (importSaving) return
          setImportOpen(false)
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={importSaving}
              onClick={() => setImportOpen(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={importSaving || importChapters.every((chapter) => !chapter.enabled)}
              onClick={() => void importWordChapters()}
            >
              {importSaving ? `导入中 ${importDone}/${importChapters.filter((c) => c.enabled).length}` : '导入选中的章节'}
            </button>
          </>
        }
      >
        <div className="import-preview">
          <p className="t-caption faint" style={{ lineHeight: 1.7 }}>
            只支持 .docx；老的 .doc 请先在 Word/WPS 里另存为 .docx。只导入文字，Word 里的图片不会带过来。导入后可以在章节里继续修改内容和顺序。
          </p>
          {importChapters.map((chapter, index) => (
            <div key={index} className="import-chapter">
              <div className="between">
                <label className="import-chapter__check">
                  <input
                    type="checkbox"
                    checked={chapter.enabled}
                    onChange={(e) => patchImportChapter(index, { enabled: e.target.checked })}
                  />
                  第 {index + 1} 章
                </label>
                <div className="row gap-2">
                  <button
                    type="button"
                    className="linklike"
                    disabled={index === 0 || importSaving}
                    onClick={() => moveImportChapter(index, -1)}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    className="linklike"
                    disabled={index === importChapters.length - 1 || importSaving}
                    onClick={() => moveImportChapter(index, 1)}
                  >
                    下移
                  </button>
                  <button
                    type="button"
                    className="linklike linklike--danger"
                    disabled={importSaving}
                    onClick={() => removeImportChapter(index)}
                  >
                    移除
                  </button>
                </div>
              </div>
              <input
                className="input"
                style={{ marginTop: 8 }}
                value={chapter.title}
                maxLength={60}
                onChange={(e) => patchImportChapter(index, { title: e.target.value })}
              />
              <p className="import-chapter__preview">
                {chapter.content.slice(0, 120) || '这一章没有正文'}
                {chapter.content.length > 120 ? '…' : ''}
              </p>
              <p className="t-tag faint">
                {chapter.content.replace(/\s+/g, '').length} 字
              </p>
            </div>
          ))}
        </div>
      </Sheet>

      <ImageCropper
        file={coverCropFile}
        title="调整封面"
        aspect={3 / 4}
        viewWidth={240}
        outputWidth={720}
        maxBytes={900_000}
        focusY={0.45}
        onCancel={() => setCoverCropFile(null)}
        onConfirm={(dataUrl) => void saveCover(dataUrl)}
      />
    </RequireAuth>
  )
}
