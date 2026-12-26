import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../state/AppContext'
import { NavBar, Sheet, useConfirm } from '../components/ui'
import { Spinner, usePageRefresh } from '../components/PullToRefresh'
import { api } from '../lib/api'
import { Badge } from '../components/Badge'
import { formatDate } from '../lib/format'

type Product = {
  id: string
  title: string
  description: string
  price: number
  currency: string
  kind: string
  value: string | null
  durationDays: number
  image: string | null
}

type Item = {
  id: string
  productId: string
  title: string
  kind: string
  value: string | null
  createdAt: string
  expiresAt: string | null
}

export function Store() {
  const { account, toast } = useApp()
  const confirm = useConfirm()
  const [data, setData] = useState<{
    points: number
    memberPoints: number
    exchangeRate: number
    products: Product[]
    mine: Item[]
    equipped: { avatarFrame: string | null; badgeStyle: string | null; plates: string[] }
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [exchangeOpen, setExchangeOpen] = useState(false)
  const [exchangeAmount, setExchangeAmount] = useState('1')
  const exchangeRate = data?.exchangeRate ?? 10

  const refresh = useCallback(async () => {
    try {
      setData(await api.store())
    } catch {
      setData(null)
    }
  }, [])

  useEffect(() => {
    if (!account) return
    void refresh()
  }, [account, refresh])

  usePageRefresh(refresh)

  const buy = async (p: Product) => {
    const ok = await confirm({
      title: `兑换「${p.title}」？`,
      message: `将消耗 ${p.price} ${p.currency === 'member' ? '会员积分' : '积分'}`,
      confirmText: '兑换',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.buyProduct(p.id)
      toast('兑换成功')
      await refresh()
    } catch (err) {
      const msg = err instanceof Error ? err.message : '兑换失败'
      if (p.currency !== 'member' && msg.includes('积分不够') && data) {
        const need = Math.max(1, Math.ceil((p.price - data.points) / exchangeRate))
        toast(`积分不够，可用会员积分按 1:${exchangeRate} 兑换普通积分`, 'error')
        setExchangeAmount(String(need))
        setExchangeOpen(true)
      } else {
        toast(msg, 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  const amountNum = Math.floor(Number(exchangeAmount) || 0)
  const exchangeGain = amountNum * exchangeRate
  const doExchange = async () => {
    if (amountNum < 1) {
      toast('请输入要兑换的会员积分数量', 'error')
      return
    }
    if (data && amountNum > data.memberPoints) {
      toast('会员积分不够', 'error')
      return
    }
    setBusy(true)
    try {
      const res = await api.exchangePoints(amountNum)
      toast(`已用 ${res.exchanged} 会员积分兑换 ${res.addedPoints} 积分`)
      setExchangeOpen(false)
      await refresh()
    } catch (err) {
      toast(err instanceof Error ? err.message : '兑换失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar title="积分商城" back />
      <div className="page__body">
        <div className="store-wallet">
          <div className="store-wallet__item">
            <span className="store-wallet__num t-num">{data?.points ?? 0}</span>
            <span className="store-wallet__label">积分</span>
          </div>
          <div className="store-wallet__item">
            <span className="store-wallet__num t-num">{data?.memberPoints ?? 0}</span>
            <span className="store-wallet__label">会员积分</span>
          </div>
        </div>
        <div className="store-exchange-bar">
          <span className="t-caption faint">{`会员积分可按 1:${exchangeRate} 兑换为普通积分`}</span>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              setExchangeAmount('1')
              setExchangeOpen(true)
            }}
          >
            兑换积分
          </button>
        </div>

        <h2 className="section__title" style={{ marginTop: 22 }}>
          商品
        </h2>

        {!data ? (
          <Spinner label="正在加载商品" />
        ) : data.products.length === 0 ? (
          <p className="t-caption faint" style={{ marginTop: 16 }}>
            暂时还没有上架的商品
          </p>
        ) : (
          <div className="store-grid">
            {data.products.map((p) => (
              <button
                key={p.id}
                type="button"
                className="store-card"
                disabled={busy}
                onClick={() => void buy(p)}
              >
                {p.image ? (
                  <img className="store-card__art" src={p.image} alt="" loading="lazy" />
                ) : p.kind === 'avatar_frame' && p.value ? (
                  <span className="store-card__art store-card__art--frame">
                    <span className={`avatar avatar--56 avatar--frame avatar--frame-${p.value}`}>
                      <span aria-hidden="true">Y</span>
                    </span>
                  </span>
                ) : p.kind === 'nameplate' && p.value ? (
                  <span className="store-card__art store-card__art--badge">
                    <Badge kind="member" style={p.value} label={p.title} />
                  </span>
                ) : (
                  <span className="store-card__art" />
                )}
                <span className="store-card__title">{p.title}</span>
                <span className="store-card__desc">{p.description}</span>
                <span className="store-card__price">
                  {p.price} {p.currency === 'member' ? '会员积分' : '积分'}
                </span>
              </button>
            ))}
          </div>
        )}

        <h2 className="section__title" style={{ marginTop: 26 }}>
          我的物品
        </h2>

        {data && data.mine.length > 0 ? (
          <div className="list">
            {data.mine.map((item) => (
              <div key={item.id} className="list__row list__row--plain">
                <span className="grow">
                  <span className="list__title" style={{ display: 'block' }}>
                    {item.title}
                  </span>
                  <span className="list__sub">
                    {item.expiresAt ? `有效期至 ${formatDate(item.expiresAt)}` : '永久'}
                  </span>
                </span>
                {(() => {
                  const equipped =
                    item.kind === 'avatar_frame'
                      ? data.equipped.avatarFrame === item.value
                      : item.kind === 'nameplate'
                        ? data.equipped.plates.includes(item.value ?? '')
                        : false
                  if (item.kind === 'custom') {
                    return <span className="t-caption faint">已领取</span>
                  }
                  return (
                    <button
                      type="button"
                      className="linklike"
                      onClick={async () => {
                        try {
                          await api.equipItem(item.id, equipped)
                          toast(equipped ? '已卸下' : '已装备')
                          await refresh()
                        } catch (err) {
                          toast(err instanceof Error ? err.message : '操作失败', 'error')
                        }
                      }}
                    >
                      {equipped ? '卸下' : '装备'}
                    </button>
                  )
                })()}
              </div>
            ))}
          </div>
        ) : (
          <p className="t-caption faint" style={{ marginTop: 12 }}>
            还没有兑换过物品
          </p>
        )}
      </div>

      <Sheet
        open={exchangeOpen}
        title="会员积分兑换积分"
        onClose={() => setExchangeOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn--ghost" onClick={() => setExchangeOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => void doExchange()}
            >
              确认兑换
            </button>
          </>
        }
      >
        <p className="t-body muted">{`1 会员积分 = ${exchangeRate} 普通积分`}</p>
        <p className="t-caption faint" style={{ marginTop: 4 }}>
          当前会员积分：{data?.memberPoints ?? 0} · 普通积分：{data?.points ?? 0}
        </p>
        <label className="pet-edit-field" style={{ marginTop: 12 }}>
          <span>兑换数量（会员积分）</span>
          <input
            className="input"
            type="number"
            min={1}
            max={data?.memberPoints ?? 0}
            value={exchangeAmount}
            onChange={(e) => setExchangeAmount(e.target.value)}
          />
        </label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {[1, 10, 50].map((n) => (
            <button
              key={n}
              type="button"
              className="btn btn--ghost"
              onClick={() => setExchangeAmount(String(n))}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setExchangeAmount(String(data?.memberPoints ?? 0))}
          >
            全部（{data?.memberPoints ?? 0}）
          </button>
        </div>
        <p className="t-body" style={{ marginTop: 10 }}>
          可得 <strong>{exchangeGain}</strong> 普通积分
        </p>
      </Sheet>
    </>
  )
}
