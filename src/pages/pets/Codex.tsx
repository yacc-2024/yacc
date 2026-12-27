import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Segmented } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api } from '../../lib/api'
import { RARITY_LABEL, RARITY_ORDER, rarityLabel } from './shared'

interface CodexItem {
  id: string
  name: string
  description: string
  rarity: string | null
  imageUrl: string | null
  active: boolean
  owned: boolean
  ownedCount: number
}

interface CodexData {
  total: number
  collected: number
  items: CodexItem[]
}

const PAGE_SIZE = 60

export function PetCodex() {
  const { account, mode } = useApp()
  const [data, setData] = useState<CodexData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rarity, setRarity] = useState('all')
  const [ownedFilter, setOwnedFilter] = useState<'all' | 'owned' | 'unowned'>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)

  const load = useCallback(async () => {
    if (mode !== 'online') return
    try {
      setData(await api.petsCodex())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }, [mode, account])

  useEffect(() => {
    void load()
  }, [load])
  usePageRefresh(load)

  if (mode !== 'online') {
    return (
      <>
        <NavBar title="灵宠图鉴" back />
        <EmptyState icon="heart" title="离线模式没有图鉴" desc="连上服务器后再来。" />
      </>
    )
  }

  if (!data) {
    return (
      <>
        <NavBar title="灵宠图鉴" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载图鉴" />}
        </div>
      </>
    )
  }

  const q = query.trim().toLowerCase()
  const filtered = data.items.filter((it) => {
    if (ownedFilter === 'owned' && !it.owned) return false
    if (ownedFilter === 'unowned' && it.owned) return false
    if (rarity === 'none' ? it.rarity !== null : rarity !== 'all' && it.rarity !== rarity) return false
    if (q && !`${it.name} ${it.description}`.toLowerCase().includes(q)) return false
    return true
  })
  // 「全部」时已拥有的排在前面；筛选/搜索不影响
  const sorted = [...filtered].sort((a, b) => Number(b.owned) - Number(a.owned))
  const visible = sorted.slice(0, limit)
  const pct = data.total > 0 ? Math.min(100, (data.collected / data.total) * 100) : 0

  return (
    <>
      <NavBar title="灵宠图鉴" back />
      <div className="page__body pets-page">
        <div className="card pet-codex-head">
          <p className="t-caption faint">已收集品种</p>
          <p className="pet-codex-count t-num">
            <strong>{data.collected}</strong> / {data.total}
          </p>
          <div className="pet-codex-progress" aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>

        <Segmented<'all' | 'owned' | 'unowned'>
          label="收集状态"
          value={ownedFilter}
          onChange={(v) => {
            setOwnedFilter(v)
            setLimit(PAGE_SIZE)
          }}
          options={[
            { value: 'all', label: '全部' },
            { value: 'owned', label: '已拥有' },
            { value: 'unowned', label: '未拥有' },
          ]}
        />

        <div className="pet-codex-tools">
          <input
            className="input"
            placeholder="搜索品种名 / 简介"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PAGE_SIZE)
            }}
          />
          <select
            className="input"
            aria-label="按稀有度筛选"
            value={rarity}
            onChange={(e) => {
              setRarity(e.target.value)
              setLimit(PAGE_SIZE)
            }}
          >
            <option value="all">全部稀有度</option>
            {RARITY_ORDER.map((r) => (
              <option key={r} value={r}>
                {RARITY_LABEL[r]}
              </option>
            ))}
            <option value="none">不限定稀有度</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon="heart" title="没有匹配的品种" desc="换个关键词或稀有度试试。" />
        ) : (
          <>
            <div className="pet-codex-grid">
              {visible.map((it) => (
                <div
                  key={it.id}
                  className={`pet-codex-card${it.owned ? ' pet-codex-card--owned' : ''}`}
                >
                  {it.imageUrl ? (
                    <img className="pet-codex-art" src={it.imageUrl} alt={it.name} loading="lazy" />
                  ) : (
                    <span className="pet-codex-art pet-codex-art--empty">{it.name.slice(0, 1)}</span>
                  )}
                  <span className="pet-codex-name">{it.name}</span>
                  <span className="pet-codex-meta">
                    {it.rarity ? rarityLabel(it.rarity) : '通用'}
                    {it.owned ? ' · 已收集' : ' · 未收集'}
                  </span>
                  {it.description ? (
                    <span className="pet-codex-desc">{it.description}</span>
                  ) : null}
                </div>
              ))}
            </div>

            {visible.length < filtered.length ? (
              <div className="pet-codex-more">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}
                >
                  显示更多（还有 {filtered.length - visible.length} 个）
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </>
  )
}
