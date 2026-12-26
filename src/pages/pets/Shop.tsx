import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, useConfirm } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetItemView, type PetMeData } from '../../lib/api'

export function itemEffectText(it: { kind: string; value: number }): string {
  if (it.kind === 'exp_pill') return `使用后 +${it.value} 经验`
  if (it.kind === 'revive') return '让一只死亡的灵宠复活'
  if (it.kind === 'energy_pill_low') return `恢复 ${it.value}% 精力`
  if (it.kind === 'energy_pill_high') return '回满精力 + 概率「灵光护体」（行动经验 +50%）'
  if (it.kind === 'cleanse') return '清除一切负面效果（不能复活）'
  return ''
}

export function PetShop() {
  const { account, mode, toast } = useApp()
  const confirm = useConfirm()
  const [items, setItems] = useState<PetItemView[] | null>(null)
  const [me, setMe] = useState<PetMeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [qty, setQty] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) return
    try {
      const [shop, mine] = await Promise.all([api.petsShop(), api.petsMe()])
      setItems(shop.items)
      setMe(mine)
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
        <NavBar title="灵宠商店" back />
        <EmptyState icon="heart" title="离线模式没有灵宠商店" desc="连上服务器后再来。" />
      </>
    )
  }
  if (!account) {
    return (
      <>
        <NavBar title="灵宠商店" back />
        <div className="page__body">
          <EmptyState icon="heart" title="先登录" desc="登录后才能购买道具。" />
        </div>
      </>
    )
  }
  if (!items || !me) {
    return (
      <>
        <NavBar title="灵宠商店" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载商店" />}
        </div>
      </>
    )
  }

  const owned = (id: string) =>
    me.inventory.find((x) => x.itemId === id)?.count ?? 0

  const qtyOf = (id: string) => {
    const n = Math.floor(Number(qty[id] ?? 1) || 1)
    return Math.max(1, Math.min(99, n))
  }
  const setQtyOf = (id: string, value: string) => setQty((q) => ({ ...q, [id]: value }))
  const maxAffordable = (it: PetItemView) => {
    const affordable = Math.floor(me.points / Math.max(1, it.price))
    const limited = it.limitEnabled ? (it.limitLeft ?? 0) : 99
    return Math.max(0, Math.min(99, affordable, limited))
  }
  const isLimitedOut = (it: PetItemView) => it.limitEnabled && (it.limitLeft ?? 0) <= 0

  const buy = async (it: PetItemView) => {
    const n = qtyOf(it.id)
    const yes = await confirm({
      title: `购买「${it.name}」×${n}？`,
      message: `将消耗 ${it.price * n} 积分，购买 ${n} 个「${it.name}」。`,
      confirmText: '购买',
    })
    if (!yes) return
    setBusy(it.id)
    try {
      await api.petsBuy(it.id, n)
      toast(`已购买「${it.name}」×${n}`)
      setQty((q) => ({ ...q, [it.id]: '1' }))
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '购买失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <NavBar
        title="灵宠商店"
        back
        action={
          <Link to="/pets/inventory" className="linklike">
            仓库
          </Link>
        }
      />
      <div className="page__body pets-page">
        <div className="pet-wallet">
          <div className="pet-wallet__item">
            <span className="pet-wallet__label">我的积分</span>
            <span className="pet-wallet__num t-num">{me.points}</span>
          </div>
          <span className="pet-wallet__divider" aria-hidden="true" />
          <div className="pet-wallet__item">
            <span className="pet-wallet__label">仓库</span>
            <span className="pet-wallet__num t-num">
              {me.inventory.reduce((s, x) => s + x.count, 0)}
            </span>
          </div>
          <Link to="/pets/inventory" className="btn btn--ghost pet-wallet__btn">
            我的仓库
          </Link>
        </div>

        <p className="t-caption faint" style={{ marginTop: 6 }}>
          积分不够？<Link to="/store" className="linklike">去积分商城用会员积分兑换</Link>
        </p>

        <h2 className="section__title">商店道具</h2>
        {items.length === 0 ? (
          <EmptyState icon="heart" title="商店里暂时没有道具" desc="过段时间再来看看。" />
        ) : (
          <div className="pet-shop-list">
            {items.map((it) => (
              <div key={it.id} className="pet-shop-item">
                <span className="pet-shop-item__glyph" aria-hidden="true">
                  {it.kind === 'exp_pill' ? '丹' : it.kind === 'revive' ? '复' : it.kind === 'energy_pill_low' ? '气' : it.kind === 'energy_pill_high' ? '灵' : it.kind === 'cleanse' ? '净' : '物'}
                </span>
                <span className="grow">
                  <span className="pet-shop-item__name">{it.name}</span>
                  <span className="t-caption faint" style={{ display: 'block' }}>
                    {it.description || itemEffectText(it)}
                  </span>
                  <span className="t-caption faint" style={{ display: 'block' }}>
                    {itemEffectText(it)}
                  </span>
                  {it.limitEnabled ? (
                    <span className="t-caption faint" style={{ display: 'block' }}>
                      每人限购 {it.limitCount} 个 · 已购 {it.bought ?? 0} · 剩余 {it.limitLeft ?? 0}
                    </span>
                  ) : null}
                </span>
                <span className="pet-shop-item__buy">
                  <span className="pet-shop-item__price t-num">{it.price} 积分 / 个</span>
                  <span className="pet-shop-qty">
                    <button
                      type="button"
                      className="pet-shop-qty__btn"
                      aria-label="减少数量"
                      disabled={busy === it.id || qtyOf(it.id) <= 1}
                      onClick={() => setQtyOf(it.id, String(qtyOf(it.id) - 1))}
                    >
                      −
                    </button>
                    <input
                      className="input pet-shop-qty__input"
                      type="number"
                      min={1}
                      max={99}
                      aria-label={`购买「${it.name}」的数量`}
                      value={qty[it.id] ?? '1'}
                      onChange={(e) => setQtyOf(it.id, e.target.value)}
                      onBlur={() => setQtyOf(it.id, String(qtyOf(it.id)))}
                    />
                    <button
                      type="button"
                      className="pet-shop-qty__btn"
                      aria-label="增加数量"
                      disabled={busy === it.id || qtyOf(it.id) >= 99}
                      onClick={() => setQtyOf(it.id, String(qtyOf(it.id) + 1))}
                    >
                      ＋
                    </button>
                  </span>
                  {maxAffordable(it) > 0 ? (
                    <button
                      type="button"
                      className="linklike"
                      disabled={busy === it.id}
                      onClick={() => setQtyOf(it.id, String(maxAffordable(it)))}
                    >
                      最多买 {maxAffordable(it)} 个
                    </button>
                  ) : isLimitedOut(it) ? (
                    <span className="t-caption faint">已限购完</span>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy === it.id || isLimitedOut(it)}
                    onClick={() => void buy(it)}
                  >
                    {isLimitedOut(it)
                      ? '已限购'
                      : busy === it.id
                        ? '购买中…'
                        : `购买 ×${qtyOf(it.id)}`}
                  </button>
                  <span className="t-caption faint">合计 {it.price * qtyOf(it.id)} 积分</span>
                  <span className="pet-shop-item__owned">仓库已有：{owned(it.id)}</span>
                </span>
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
    </>
  )
}
