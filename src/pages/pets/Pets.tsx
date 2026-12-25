import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, useConfirm } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetMeData } from '../../lib/api'
import { QUEST_LABEL, formLabel, rarityLabel, shortNum } from './shared'
import { PetArt } from './PetArt'

export function Pets() {
  const { account, mode, toast } = useApp()
  const confirm = useConfirm()
  const [data, setData] = useState<PetMeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
        <NavBar title="灵宠" back />
        <EmptyState icon="heart" title="离线模式没有灵宠" desc="灵宠系统需要连接线上服务器，离线模式暂时不能玩。" />
      </>
    )
  }

  if (!account) {
    return (
      <>
        <NavBar title="灵宠" back />
        <div className="page__body">
          <EmptyState icon="heart" title="先登录" desc="登录后就能领养你们的灵宠。" />
          <Link to="/login" className="btn btn--primary" style={{ marginTop: 16 }}>
            去登录
          </Link>
        </div>
      </>
    )
  }

  if (!data) {
    return (
      <>
        <NavBar title="灵宠" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载灵宠" />}
        </div>
      </>
    )
  }

  const cfg = data.config
  const allQuestDone = data.quests.every((q) => q.completed)

  const claimStarter = async () => {
    setBusy(true)
    try {
      await api.petsStarter()
      toast('恭喜，第一只灵宠已到手')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '领取失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const unlockSlot = async () => {
    const next = data.room.slotsUnlocked + 1
    const cost = cfg.slots.unlockCost[next] ?? 0
    const yes = await confirm({
      title: '解锁灵宠小窝位置？',
      message: `将消耗 ${cost} 积分，解锁第 ${next} 格。`,
      confirmText: '解锁',
    })
    if (!yes) return
    setBusy(true)
    try {
      await api.petsUnlockSlot()
      toast(`已解锁第 ${next} 格`)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '解锁失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar
        title="灵宠"
        back
        action={
          <Link to="/pets/rank" className="linklike">
            榜单
          </Link>
        }
      />
      <div className="page__body pets-page">
        <div className="pet-wallet">
          <div className="pet-wallet__item">
            <span className="pet-wallet__num t-num">{data.points}</span>
            <span className="pet-wallet__label">积分</span>
          </div>
          <div className="pet-wallet__item">
            <span className="pet-wallet__num t-num">
              {data.pets.length}/{data.room.slotsUnlocked}
            </span>
            <span className="pet-wallet__label">小窝已用</span>
          </div>
          <Link to="/pets/draw" className="btn btn--primary pet-wallet__btn">
            去抽取
          </Link>
        </div>

        {!data.starterClaimed ? (
          <div className="card pet-welcome">
            <p className="pet-welcome__title">欢迎来到灵宠系统</p>
            <p className="t-caption faint">
              认证成员的第一只灵宠<strong>免费</strong>。领到之后跟着新手任务走，一天就能到 10 级、开灵宠小窝。
            </p>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => void claimStarter()}
            >
              免费领取第一只灵宠
            </button>
          </div>
        ) : null}

        {data.pendingBatches.length > 0 ? (
          <Link to="/pets/draw" className="card pet-notice">
            <span className="grow">有一批十连还没选，去挑一只留下</span>
            <span className="pet-notice__arrow">→</span>
          </Link>
        ) : null}

        {data.pets.length > 0 ? (
          <>
            <h2 className="section__title">我的灵宠</h2>
            <div className="pet-grid">
              {data.pets.map((p) => (
                <Link
                  key={p.id}
                  to={`/pets/${p.id}`}
                  className={`pet-card pet-card--${p.rarity}${p.status === 'dead' ? ' pet-card--dead' : ''}`}
                >
                  <PetArt pet={p} className="pet-card__glyph" />
                  <span className="pet-card__name">{p.name}</span>
                  <span className="pet-card__meta">
                    {rarityLabel(p.rarity)} · {formLabel(p.form)}
                  </span>
                  <span className="pet-card__meta">Lv.{p.level}</span>
                  <span className="pet-card__power">战力 {shortNum(p.power)}</span>
                  {p.shown ? <span className="pet-card__badge">展示中</span> : null}
                  {p.status === 'dead' ? <span className="pet-card__badge">已死亡</span> : null}
                  {p.deifiedAt ? <span className="pet-card__badge">已封神</span> : null}
                </Link>
              ))}
            </div>
          </>
        ) : null}

        {data.room.open ? (
          <div className="card pet-room">
            <div className="row gap-2" style={{ alignItems: 'center' }}>
              <span className="grow">
                <span className="t-title3">灵宠小窝</span>
                <span className="t-caption faint" style={{ display: 'block', marginTop: 2 }}>
                  已解锁 {data.room.slotsUnlocked} / {cfg.slots.max} 格
                </span>
              </span>
              {data.room.slotsUnlocked < cfg.slots.max ? (
                <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void unlockSlot()}>
                  解锁下一格（
                  {cfg.slots.unlockCost[data.room.slotsUnlocked + 1] ?? 0} 积分）
                </button>
              ) : (
                <span className="t-caption faint">已满格</span>
              )}
            </div>
          </div>
        ) : data.starterClaimed ? (
          <p className="t-caption faint" style={{ marginTop: 16 }}>
            第一只灵宠到 {cfg.level.roomOpenLevel} 级后开放灵宠小窝（共 {cfg.slots.max} 格）。
          </p>
        ) : null}

        {!allQuestDone && data.starterClaimed ? (
          <>
            <h2 className="section__title">新手任务</h2>
            <div className="list pet-quests">
              {data.quests.map((q) => (
                <div key={q.key} className={`pet-quest${q.completed ? ' pet-quest--done' : ''}`}>
                  <span className="grow">
                    <span className="pet-quest__name">{QUEST_LABEL[q.key] ?? q.key}</span>
                    <span className="t-caption faint">
                      {' '}
                      {q.completed ? '已完成' : `${q.progress}/${q.need}`}
                    </span>
                  </span>
                  <span className="pet-quest__exp">+{q.exp} 经验</span>
                </div>
              ))}
            </div>
          </>
        ) : null}

        <div className="pet-links">
          <Link to="/pets/rank" className="card pet-link">
            灵宠战力榜
          </Link>
          <Link to="/pets/rank" className="card pet-link">
            灵宠封神榜
          </Link>
        </div>
      </div>
    </>
  )
}
