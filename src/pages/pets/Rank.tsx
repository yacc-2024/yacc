import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Segmented } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetPersonalBoardItem, type PetView } from '../../lib/api'
import {
  elementLabel,
  formLabel,
  rarityLabel,
  shortNum,
} from './shared'
import { PetArt } from './PetArt'
import { WeeklyTitleBadge } from '../../components/Badge'

type BoardItem = PetView & {
  rank: number
  owner: { name: string; uid: string }
  weeklyTitle?: { title: string; style: string; rank: number } | null
}
type BoardScope = 'power' | 'deify' | 'personal'

export function PetRank() {
  const { mode, account } = useApp()
  const [searchParams] = useSearchParams()
  const [scope, setScope] = useState<BoardScope>(() => {
    const s = searchParams.get('scope')
    return s === 'deify' ? 'deify' : s === 'personal' ? 'personal' : 'power'
  })
  const [items, setItems] = useState<Array<BoardItem | PetPersonalBoardItem> | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (mode !== 'online') return
    try {
      // 先记「看过这个榜」的任务（POST，不吃 GET 缓存），再拉榜单
      if (account?.verified && scope !== 'personal') {
        try {
          await api.petsQuestView(scope)
        } catch {
          /* 任务记录失败不影响看榜 */
        }
      }
      const res = await api.petsLeaderboard(scope)
      setItems(res.items as Array<BoardItem | PetPersonalBoardItem>)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }, [mode, scope, account])

  useEffect(() => {
    setItems(null)
    void load()
  }, [load])
  usePageRefresh(load)

  return (
    <>
      <NavBar title="灵宠榜" back />
      <div className="page__body pets-page">
        <Segmented
          label="灵宠榜"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'power', label: '战力榜 Top 20' },
            { value: 'personal', label: '个人战力总榜' },
            { value: 'deify', label: '封神榜' },
          ]}
        />
        <p className="t-caption faint" style={{ margin: '10px 0 14px' }}>
          {scope === 'power'
            ? '每人只取最强的一只灵宠，按战力从高到低展示前 20 名。每周一 00:00（北京时间）结算，前 20 名获得 7 天称号。'
            : scope === 'personal'
              ? '按账号统计全部灵宠的战力之和，展示全服前 20 名。'
              : '达到门槛自动封神，按战力从高到低排。'}
        </p>

        {!items ? (
          error ? (
            <EmptyState icon="heart" title="加载失败" desc={error} />
          ) : (
            <Spinner label="正在加载榜单" />
          )
        ) : items.length === 0 ? (
          <EmptyState icon="heart" title="榜单还是空的" desc="还没有灵宠上榜。" />
        ) : scope === 'personal' ? (
          <div className="list pet-rank">
            {(items as PetPersonalBoardItem[]).map((item) => (
              <div
                key={`personal-${item.owner.uid}`}
                className={`pet-rank__row${
                  item.rank <= 3 ? ` pet-rank__row--top pet-rank__row--${item.rank}` : ''
                }`}
              >
                <span className={`pet-rank__no pet-rank__no--${item.rank}`}>{item.rank}</span>
                <span className="grow">
                  <span className="pet-rank__name">
                    <Link to={`/u/${item.owner.uid}`} className="linklike">
                      {item.owner.name}
                    </Link>
                  </span>
                  <span className="t-caption faint" style={{ display: 'block' }}>
                    拥有 {item.petCount} 只灵宠
                  </span>
                </span>
                <span className="pet-rank__power t-num">{shortNum(item.power)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="list pet-rank">
            {(items as BoardItem[]).map((item) => (
              <div
                key={item.id}
                className={`pet-rank__row${
                  item.rank <= 3 ? ` pet-rank__row--top pet-rank__row--${item.rank}` : ''
                }`}
              >
                <span className={`pet-rank__no pet-rank__no--${item.rank}`}>{item.rank}</span>
                <PetArt pet={item} className="pet-rank__glyph" />
                <span className="grow">
                  <span className="pet-rank__name">
                    {item.name}
                    <span className="t-caption faint"> · {rarityLabel(item.rarity)}</span>
                  </span>
                  <span className="t-caption faint" style={{ display: 'block' }}>
                    Lv.{item.level} · {formLabel(item.form)} · {elementLabel(item.element)} ·{' '}
                    <Link to={`/u/${item.owner.uid}`} className="linklike">
                      {item.owner.name}
                    </Link>
                    {item.weeklyTitle ? (
                      <>
                        {' '}
                        <WeeklyTitleBadge
                          title={item.weeklyTitle.title}
                          style={item.weeklyTitle.style}
                        />
                      </>
                    ) : null}
                  </span>
                </span>
                <span className="pet-rank__power t-num">{shortNum(item.power)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
