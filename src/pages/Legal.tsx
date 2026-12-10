import { useParams } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { NavBar, EmptyState } from '../components/ui'
import { LEGAL_DOCS, LEGAL_VERSION } from '../data/legal'
import privacyMd from '../../docs/legal/privacy-policy.md?raw'
import termsMd from '../../docs/legal/user-agreement.md?raw'
import bookshelfMd from '../../docs/legal/bookshelf-creator-agreement.md?raw'
import rulesMd from '../../docs/legal/bookshelf-content-rules.md?raw'

const CONTENT: Record<string, { title: string; body: string }> = {
  terms: { title: '用户服务协议', body: termsMd },
  privacy: { title: '隐私政策', body: privacyMd },
  bookshelf: { title: '书架创作者协议', body: bookshelfMd },
  'bookshelf-rules': { title: '书架内容规范', body: rulesMd },
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }

function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null

  const flushParagraph = () => {
    const text = paragraph.join(' ').trim()
    if (text) blocks.push({ type: 'paragraph', text })
    paragraph = []
  }
  const flushList = () => {
    if (list && list.items.length > 0) blocks.push({ type: 'list', ...list })
    list = null
  }
  const flush = () => {
    flushParagraph()
    flushList()
  }

  for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) {
      flush()
      continue
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        text: heading[2].trim(),
      })
      continue
    }

    const bullet = /^[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      flushParagraph()
      if (!list || list.ordered) {
        flushList()
        list = { ordered: false, items: [] }
      }
      list.items.push(bullet[1].trim())
      continue
    }

    const ordered = /^\d+\.\s+(.*)$/.exec(line)
    if (ordered) {
      flushParagraph()
      if (!list || !list.ordered) {
        flushList()
        list = { ordered: true, items: [] }
      }
      list.items.push(ordered[1].trim())
      continue
    }

    flushList()
    paragraph.push(line.trim())
  }
  flush()
  return blocks
}

function renderBold(text: string, key: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={`${key}-${index}`}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={`${key}-${index}`}>{part}</span>
        ),
      )}
    </>
  )
}

export function LegalPage() {
  const { slug = '' } = useParams()
  const doc = CONTENT[slug]
  const meta = LEGAL_DOCS.find((item) => item.slug === slug)

  if (!doc) {
    return (
      <>
        <NavBar title="协议与隐私" back />
        <div className="page__body">
          <EmptyState icon="info" title="找不到这份协议" desc="回到协议列表重新选择。" />
        </div>
      </>
    )
  }

  const blocks = parseMarkdown(doc.body)

  return (
    <>
      <NavBar title={doc.title} back />
      <div className="page__body">
        <p className="legal-version">
          版本 {LEGAL_VERSION} · {meta?.summary ?? ''}
        </p>
        <article className="legal-doc">
          {blocks.map((block, index) => {
            if (block.type === 'heading') {
              if (block.level === 1) return null
              if (block.level === 2) {
                return (
                  <h2 key={index} className="legal-doc__h2">
                    {block.text}
                  </h2>
                )
              }
              return (
                <h3 key={index} className="legal-doc__h3">
                  {block.text}
                </h3>
              )
            }
            if (block.type === 'list') {
              const Tag = block.ordered ? 'ol' : 'ul'
              return (
                <Tag key={index} className="legal-doc__list">
                  {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>{renderBold(item, `${index}-${itemIndex}`)}</li>
                  ))}
                </Tag>
              )
            }
            return (
              <p key={index} className="legal-doc__p">
                {renderBold(block.text, String(index))}
              </p>
            )
          })}
        </article>
        <p className="legal-footer">
          看完可以返回。涉及书架发布时，发布前还会再次请你确认。
        </p>
      </div>
    </>
  )
}

export function LegalIndex() {
  return (
    <>
      <NavBar title="协议与隐私" back />
      <div className="page__body">
        <p className="t-caption faint" style={{ lineHeight: 1.7 }}>
          使用 YACC 前请了解以下规则。书架作品在发布前必须同意创作者协议和隐私政策。
        </p>
        <div className="list" style={{ marginTop: 16 }}>
          {LEGAL_DOCS.map((doc) => (
            <Link key={doc.key} to={`/legal/${doc.slug}`} className="legal-link">
              <span className="grow">
                <span className="legal-link__title">{doc.title}</span>
                <span className="legal-link__desc">{doc.summary}</span>
              </span>
              <span className="legal-link__version">v{LEGAL_VERSION}</span>
            </Link>
          ))}
        </div>
        <p className="legal-footer">
          有疑问或需要举报侵权，请通过「我的 → 消息」联系管理员，或通过学校指导老师联系 YACC 创作组。
        </p>
      </div>
    </>
  )
}
