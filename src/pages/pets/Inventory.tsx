import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Sheet } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetInventoryItem, type PetMeData } from '../../lib/api'
import { rarityLabel } from './shared'

export function PetInventory() {
  const { account, mode, toast } = useApp()
  const [data, setData] = useState<PetMeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [using, setUsing] = useState<PetInventoryItem | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [useCount, setUseCount] = useState('1')

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) return
    try {
      setData(await api.petsMe())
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
        <NavBar title="我的仓库" back />
        <EmptyState icon="heart" title="离线模式没有仓库" desc="连上服务器后再来。" />
      </>
    )
  }
  if (!account) {
    return (
      <>
        <NavBar title="我的仓库" back />
        <div className="page__body">
          <EmptyState icon="heart" title="先登录" desc="登录后才能看到自己的仓库。" />
        </div>
      </>
    )
  }
  if (!data) {
    return (
      <>
        <NavBar title="我的仓库" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载仓库" />}
        </div>
      </>
    )
  }

  const items = data.inventory
  const candidates = using
    ? data.pets.filter((p) =>
        using.kind === 'revive' ? p.status === 'dead' : p.status !== 'dead',
      )
    : []

  const useOn = async (petId: string, petName: string) => {
    if (!using) return
    const wanted = Math.max(1, Math.min(using.count, Math.floor(Number(useCount) || 1)))
    setBusy(petId)
    try {
      const res = await api.petsUseItem(petId, using.itemId, wanted)
      toast(
        using.kind === 'revive'
          ? `「${petName}」已复活`
          : `已对「${petName}」使用${using.name} ×${res.used ?? wanted}`,
      )
      setUsing(null)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '使用失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <NavBar
        title="我的仓库"
        back
        action={
          <Link to="/pets/shop" className="linklike">
            灵宠商店
          </Link>
        }
      />
      <div className="page__body pets-page">
        <div className="pet-wallet">
          <div className="pet-wallet__item">
            <span className="pet-wallet__label">我的积分</span>
            <span className="pet-wallet__num t-num">{data.points}</span>
          </div>
          <span className="pet-wallet__divider" aria-hidden="true" />
          <div className="pet-wallet__item">
            <span className="pet-wallet__label">道具总数</span>
            <span className="pet-wallet__num t-num">
              {items.reduce((s, x) => s + x.count, 0)}
            </span>
          </div>
          <Link to="/pets/shop" className="btn btn--primary pet-wallet__btn">
            去灵宠商店
          </Link>
        </div>

        <h2 className="section__title">我的道具</h2>
        {items.length === 0 ? (
          <EmptyState icon="heart" title="仓库还是空的" desc="签到或到灵宠商店买点道具吧。" />
        ) : (
          <div className="pet-inventory-list">
            {items.map((it) => (
              <div key={it.itemId} className="pet-inventory-item">
                <span className="pet-inventory-item__count t-num">×{it.count}</span>
                <span className="grow">
                  <span className="pet-shop-item__name">{it.name}</span>
                  <span className="t-caption faint" style={{ display: 'block' }}>
                    {it.description}
                  </span>
                </span>
                {['exp_pill', 'revive', 'energy_pill_low', 'energy_pill_high', 'cleanse'].includes(it.kind) ? (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={it.count < 1}
                    onClick={() => {
                      setUseCount('1')
                      setUsing(it)
                    }}
                  >
                    使用
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <p className="t-caption faint" style={{ marginTop: 16 }}>
          <Link to="/pets" className="linklike">
            返回灵宠系统
          </Link>
        </p>
      </div>

      <Sheet
        open={!!using}
        title={using ? `用「${using.name}」` : ''}
        onClose={() => setUsing(null)}
        footer={
          <button type="button" className="btn btn--ghost" onClick={() => setUsing(null)}>
            关闭
          </button>
        }
      >
        {using ? (
          <>
            <p className="t-caption faint" style={{ marginBottom: 8 }}>
              {using.kind === 'exp_pill'
                ? `选一只要使用${using.name}的灵宠（每个 +${using.value} 经验）`
                : using.kind === 'energy_pill_low' || using.kind === 'energy_pill_high'
                  ? `选一只要恢复精力的灵宠（${using.name}）`
                  : using.kind === 'cleanse'
                    ? `选一只要清除负面效果的灵宠（${using.name}）`
                    : '选一只已经死亡的灵宠复活'}
            </p>
            {(using.kind === 'exp_pill' || using.kind === 'energy_pill_low' || using.kind === 'energy_pill_high') && using.count > 1 ? (
              <div className="pet-use-count">
                <label>
                  <span>使用数量</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={using.count}
                    value={useCount}
                    onChange={(e) => setUseCount(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setUseCount(String(using.count))}
                >
                  全部（{using.count}）
                </button>
                <span className="t-caption faint">最多 {using.count} 个</span>
              </div>
            ) : null}
            {candidates.length === 0 ? (
              <p className="t-caption faint">
                {using.kind === 'revive' ? '没有需要复活的灵宠。' : '没有可以使用的灵宠。'}
              </p>
            ) : (
              <div className="list">
                {candidates.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="list__row"
                    disabled={busy === p.id}
                    onClick={() => void useOn(p.id, p.name)}
                  >
                    <span className="grow" style={{ textAlign: 'left' }}>
                      <span className="list__title" style={{ display: 'block' }}>
                        {p.name}
                      </span>
                      <span className="list__sub">
                        {rarityLabel(p.rarity)} · Lv.{p.level} · 战力 {p.power}
                        {p.status === 'dead' ? ' · 已死亡' : ''}
                      </span>
                    </span>
                    <span className="t-caption">{busy === p.id ? '使用中…' : '使用'}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : null}
      </Sheet>
    </>
  )
}
