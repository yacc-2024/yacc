import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, useConfirm } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetMeData, type PetView } from '../../lib/api'
import {
  RARITY_LABEL,
  RARITY_ORDER,
  elementLabel,
  rarityLabel,
} from './shared'
import { PetArt } from './PetArt'

function percent(rate: number): string {
  return `${Number((rate * 100).toFixed(2))}%`
}

export function PetDraw() {
  const { account, mode, toast } = useApp()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [data, setData] = useState<PetMeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [batch, setBatch] = useState<{
    id: string
    items: PetView[]
    cost?: number
    refund?: number
  } | null>(null)
  const [singleResult, setSingleResult] = useState<PetView | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) return
    try {
      const next = await api.petsMe()
      setData(next)
      setError(null)
      setBatch((prev) => {
        if (prev) return prev
        const pending = next.pendingBatches[0]
        return pending
          ? {
              id: pending.id,
              items: pending.items,
              cost: pending.cost,
              refund: pending.refund,
            }
          : null
      })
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
        <NavBar title="抽取灵宠" back />
        <EmptyState icon="heart" title="离线模式不能抽取" desc="连上服务器后再来。" />
      </>
    )
  }
  if (!account) {
    return (
      <>
        <NavBar title="抽取灵宠" back />
        <div className="page__body">
          <EmptyState icon="heart" title="先登录" desc="登录后才能抽取灵宠。" />
        </div>
      </>
    )
  }
  if (!data) {
    return (
      <>
        <NavBar title="抽取灵宠" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载" />}
        </div>
      </>
    )
  }

  const cfg = data.config
  const slots = data.room.slotsUnlocked
  const full = data.pets.length >= slots
  const canDraw = data.starterClaimed && !full

  const doDraw = async (kind: 'single' | 'ten') => {
    const cost = kind === 'single' ? cfg.gacha.singleCost : cfg.gacha.tenCost
    const yes = await confirm({
      title: kind === 'single' ? '单抽一次？' : '十连抽一次？',
      message: `将消耗 ${cost} 积分。${kind === 'ten' ? '十连出 10 张，只能选 1 张留下。' : ''}`,
      confirmText: '抽取',
    })
    if (!yes) return
    setBusy(true)
    try {
      const res = await api.petsDraw(kind)
      if (res.mode === 'ten') {
        setSingleResult(null)
        setBatch({ id: res.batch.id, items: res.batch.items, refund: res.refund })
        toast('十连出结果了，挑一张留下')
      } else {
        setSingleResult(res.pet)
        toast(`抽到了「${res.pet.name}」`)
      }
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '抽取失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const choose = async (index: number) => {
    if (!batch) return
    setBusy(true)
    try {
      const res = await api.petsChoose(batch.id, index)
      toast(`「${res.pet.name}」已加入你的小窝`)
      navigate(`/pets/${res.pet.id}`)
    } catch (err) {
      toast(err instanceof Error ? err.message : '选择失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const abandonBatch = async () => {
    if (!batch) return
    const refundAmount =
      batch.refund ?? Math.floor(cfg.gacha.tenCost * cfg.gacha.tenAbandonRefundRate)
    const yes = await confirm({
      title: '全部放弃这 10 张？',
      message: `将放弃这次十连的全部结果，返还 ${refundAmount} 积分（${Math.round(
        cfg.gacha.tenAbandonRefundRate * 100,
      )}%）。放弃后不能恢复。`,
      confirmText: '全部放弃',
    })
    if (!yes) return
    setBusy(true)
    try {
      const res = await api.petsDrawAbandon(batch.id)
      toast(`已全部放弃，返还 ${res.refunded} 积分`)
      setBatch(null)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '放弃失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar title="抽取灵宠" back />
      <div className="page__body pets-page">
        <div className="pet-wallet">
          <div className="pet-wallet__item">
            <span className="pet-wallet__num t-num">{data.points}</span>
            <span className="pet-wallet__label">积分</span>
          </div>
          <div className="pet-wallet__item">
            <span className="pet-wallet__num t-num">
              {data.pets.length}/{slots}
            </span>
            <span className="pet-wallet__label">小窝已用</span>
          </div>
        </div>

        {!data.starterClaimed ? (
          <div className="card pet-welcome">
            <p className="pet-welcome__title">先领第一只灵宠</p>
            <p className="t-caption faint">第一只是免费的，领完再回来抽。</p>
            <Link to="/pets" className="btn btn--primary">
              去领取
            </Link>
          </div>
        ) : null}

        {batch ? (
          <>
            <h2 className="section__title">十连结果 · 选 1 张留下</h2>
            <p className="t-caption faint" style={{ marginBottom: 10 }}>
              选中的会成为你的灵宠，其余 9 张会消失。只能选一次。
            </p>
            <div className="pet-draw-batchbar">
              <span className="t-caption faint">
                也可以全部放弃，返还 10% 积分（约{' '}
                {batch.refund ??
                  Math.floor(cfg.gacha.tenCost * cfg.gacha.tenAbandonRefundRate)}{' '}
                积分）
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => void abandonBatch()}
              >
                全部放弃
              </button>
            </div>
            <div className="pet-grid pet-grid--draft">
              {batch.items.map((item, index) => (
                <button
                  key={index}
                  type="button"
                  className={`pet-card pet-card--${item.rarity} pet-card--pick`}
                  disabled={busy}
                  onClick={() => void choose(index)}
                >
                  <PetArt pet={item} className="pet-card__glyph" />
                  <span className="pet-card__name">{item.name}</span>
                  <span className="pet-card__meta">
                    {rarityLabel(item.rarity)} · {elementLabel(item.element)}
                  </span>
                  <span className="pet-card__power">战力 {item.power}</span>
                  <span className="pet-card__pick">选它</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 className="section__title">抽取</h2>
            <div className="pet-draw-actions">
              <button
                type="button"
                className="pet-draw-btn pet-draw-btn--single"
                disabled={busy || !canDraw}
                onClick={() => void doDraw('single')}
              >
                <span className="pet-draw-btn__tag">单抽</span>
                <span className="pet-draw-btn__name">抽 1 只</span>
                <span className="pet-draw-btn__price">{cfg.gacha.singleCost} 积分</span>
              </button>
              <button
                type="button"
                className="pet-draw-btn pet-draw-btn--ten"
                disabled={busy || !canDraw}
                onClick={() => void doDraw('ten')}
              >
                <span className="pet-draw-btn__tag">十连</span>
                <span className="pet-draw-btn__name">10 张选 1</span>
                <span className="pet-draw-btn__price">{cfg.gacha.tenCost} 积分</span>
                {cfg.gacha.tenPity ? (
                  <span className="pet-draw-btn__hint">保底至少 1 张史诗+</span>
                ) : null}
              </button>
            </div>

            {data.starterClaimed && full ? (
              <p className="t-caption faint" style={{ marginTop: 10 }}>
                小窝没有空位了，先回灵宠页解锁位置或放生一只。
              </p>
            ) : null}

            {singleResult ? (
              <Link to={`/pets/${singleResult.id}`} className="card pet-draw-result">
                <span className="grow">
                  抽到了 <strong>{singleResult.name}</strong>（{rarityLabel(singleResult.rarity)} ·{' '}
                  {elementLabel(singleResult.element)}）
                </span>
                <span>查看 →</span>
              </Link>
            ) : null}
          </>
        )}

        <h2 className="section__title">概率公示</h2>
        <div className="list pet-rates">
          {RARITY_ORDER.map((r) => (
            <div key={r} className="pet-rate">
              <span className={`pet-rate__dot pet-rate__dot--${r}`} />
              <span className="grow">{RARITY_LABEL[r]}</span>
              <span className="t-num">{percent(Number(cfg.gacha.rates[r] ?? 0))}</span>
            </div>
          ))}
        </div>
        <p className="t-caption faint" style={{ marginTop: 10 }}>
          {cfg.gacha.tenPity
            ? `十连保底：10 张里至少 1 张${rarityLabel(cfg.gacha.tenPity)}及以上。`
            : '十连不设保底。'}
          概率可在管理员后台调整。
        </p>
      </div>
    </>
  )
}
