/** 协议版本：每次实质修改协议内容时更新 */
export const LEGAL_VERSION = '2026-12-10'

/** 书架发布前必须同意的协议 */
export const BOOKSHELF_REQUIRED_AGREEMENTS = ['bookshelf_author', 'privacy'] as const

export type LegalAgreementKey =
  | 'terms'
  | 'privacy'
  | 'bookshelf_author'
  | 'bookshelf_rules'

export interface LegalDocMeta {
  key: LegalAgreementKey
  slug: string
  title: string
  summary: string
}

export const LEGAL_DOCS: LegalDocMeta[] = [
  {
    key: 'terms',
    slug: 'terms',
    title: 'YACC 用户服务协议',
    summary: '账号、使用规则、内容与责任的基本约定',
  },
  {
    key: 'privacy',
    slug: 'privacy',
    title: 'YACC 隐私政策',
    summary: '我们收集哪些信息、为什么收集、如何保护',
  },
  {
    key: 'bookshelf_author',
    slug: 'bookshelf',
    title: 'YACC 书架创作者协议',
    summary: '原创承诺、授权范围、审核与侵权处理',
  },
  {
    key: 'bookshelf_rules',
    slug: 'bookshelf-rules',
    title: 'YACC 书架内容规范',
    summary: '原创标准、引用规则与禁止发布的内容',
  },
]
