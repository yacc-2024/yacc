/**
 * 浏览器端 .docx 解析。
 * 不把 mammoth 打进主包，只有在用户点「导入 Word」时才加载这个 600KB 的脚本。
 * 只支持 .docx；老的 .doc 需要先另存为 .docx。
 */

interface MammothApi {
  convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<{
    value: string
    messages: unknown[]
  }>
}

declare global {
  interface Window {
    mammoth?: MammothApi
  }
}

export interface DocxChapter {
  title: string
  content: string
}

export const DOCX_MAX_BYTES = 1 * 1024 * 1024
export const DOCX_MAX_CHAPTERS = 100
export const DOCX_MAX_CHAPTER_CHARS = 200_000

let loading: Promise<MammothApi> | null = null

function loadMammoth(): Promise<MammothApi> {
  if (typeof window === 'undefined') return Promise.reject(new Error('只能在浏览器里导入'))
  if (window.mammoth) return Promise.resolve(window.mammoth)
  if (loading) return loading

  loading = new Promise<MammothApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-yacc-mammoth]',
    )
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.mammoth) resolve(window.mammoth)
        else reject(new Error('Word 解析组件没有加载成功'))
      })
      existing.addEventListener('error', () => reject(new Error('Word 解析组件加载失败')))
      return
    }

    const script = document.createElement('script')
    script.src = '/vendor/mammoth.browser.min.js'
    script.async = true
    script.dataset.yaccMammoth = '1'
    const timer = window.setTimeout(() => {
      reject(new Error('Word 解析组件加载超时，请检查网络后重试'))
    }, 30_000)
    script.addEventListener('load', () => {
      window.clearTimeout(timer)
      if (window.mammoth) resolve(window.mammoth)
      else reject(new Error('Word 解析组件没有加载成功'))
    })
    script.addEventListener('error', () => {
      window.clearTimeout(timer)
      reject(new Error('Word 解析组件加载失败'))
    })
    document.head.appendChild(script)
  }).catch((err) => {
    loading = null
    throw err
  })

  return loading
}

/** 把段落/标题/列表拍平成纯文本块 */
function htmlToBlocks(html: string): Array<{ tag: string; text: string }> {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const blocks: Array<{ tag: string; text: string }> = []

  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase()
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        const text = child.textContent?.trim()
        if (text) blocks.push({ tag, text })
        continue
      }
      if (tag === 'ul' || tag === 'ol') {
        for (const li of Array.from(child.querySelectorAll(':scope > li'))) {
          const text = li.textContent?.trim()
          if (text) blocks.push({ tag: 'p', text })
        }
        continue
      }
      if (tag === 'table') {
        for (const row of Array.from(child.querySelectorAll('tr'))) {
          const cells = Array.from(row.querySelectorAll('th,td'))
            .map((cell) => cell.textContent?.trim() ?? '')
            .filter(Boolean)
          if (cells.length) blocks.push({ tag: 'p', text: cells.join(' ｜ ') })
        }
        continue
      }
      if (tag === 'p' || tag === 'blockquote') {
        const text = child.textContent?.trim()
        if (text) blocks.push({ tag, text })
        continue
      }
      // div/section 等容器继续往下找
      if (child.children.length > 0) walk(child)
    }
  }

  walk(doc.body)
  return blocks
}

function looksLikeChapterTitle(text: string): boolean {
  return /^(第[0-9一二三四五六七八九十百千零两]+[章节回篇卷]|序章|楔子|前言|后记|尾声)/.test(
    text.trim(),
  )
}

/**
 * 解析 .docx，按「标题 1/2」优先拆分；没有标题样式时按「第X章」这类段落兜底。
 */
export async function parseDocx(file: File): Promise<DocxChapter[]> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.doc') && !name.endsWith('.docx')) {
    throw new Error('暂时不支持 Word 的 .doc 老格式，请在 Word/WPS 里另存为 .docx 后再导入')
  }
  if (!name.endsWith('.docx')) throw new Error('请选择 .docx 文件')
  if (file.size > DOCX_MAX_BYTES) throw new Error('文件超过 1MB，请拆分成更小的文件')

  const mammoth = await loadMammoth()
  const arrayBuffer = await file.arrayBuffer()
  let html = ''
  try {
    const result = await mammoth.convertToHtml({ arrayBuffer })
    html = result.value ?? ''
  } catch {
    throw new Error('这个 Word 文件解析失败，请确认它是正常的 .docx')
  }

  const blocks = htmlToBlocks(html)
  if (blocks.length === 0) throw new Error('没有从 Word 里读到文字内容')

  const hasHeading = blocks.some((b) => b.tag === 'h1' || b.tag === 'h2')
  const chapters: DocxChapter[] = []
  let current: DocxChapter | null = null

  const pushChapter = () => {
    if (!current) return
    const content = current.content.trim()
    if (content || chapters.length === 0) chapters.push(current)
  }

  for (const block of blocks) {
    const isHeading = block.tag === 'h1' || block.tag === 'h2'
    const startsChapter =
      isHeading || (!hasHeading && looksLikeChapterTitle(block.text))

    if (startsChapter) {
      pushChapter()
      current = {
        title: block.text.replace(/\s+/g, ' ').slice(0, 60),
        content: '',
      }
      continue
    }

    if (!current) {
      // 第一个标题之前的内容：如果有，单独成「前言」
      current = { title: hasHeading ? '前言' : '导入内容', content: '' }
    }

    if (block.tag === 'h3' || block.tag === 'h4') {
      current.content += `\n\n${block.text}\n\n`
    } else {
      current.content += `${block.text}\n\n`
    }
  }
  pushChapter()

  const cleaned = chapters
    .map((chapter) => ({
      title: chapter.title.trim() || '未命名章节',
      content: chapter.content.replace(/\n{3,}/g, '\n\n').trim(),
    }))
    .filter((chapter) => chapter.title || chapter.content)

  if (cleaned.length === 0) throw new Error('没有从 Word 里读到内容')
  if (cleaned.length > DOCX_MAX_CHAPTERS) {
    throw new Error(`一次最多导入 ${DOCX_MAX_CHAPTERS} 章，请拆分文件`)
  }
  for (const chapter of cleaned) {
    if (chapter.content.length > DOCX_MAX_CHAPTER_CHARS) {
      throw new Error(`「${chapter.title}」超过单章字数上限，请拆分后再导入`)
    }
  }
  return cleaned
}
