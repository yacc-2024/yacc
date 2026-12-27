import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetBattleView } from '../../lib/api'
import { formatDateTime } from '../../lib/format'

export function PetBattle() {
  const { id } = useParams<{ id: string }>()
  const { account, mode } = useApp()
  const [battle, setBattle] = useState<PetBattleView | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (mode !== 'online' || !account || !id) return
    try {
      setBattle(await api.petsBattleView(id))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }, [mode, account, id])

  useEffect(() => {
    void load()
  }, [load])
  usePageRefresh(load)

  if (mode !== 'online') {
    return (
      <>
        <NavBar title="战报" back />
        <EmptyState icon="heart" title="离线模式没有战报" desc="连上服务器后再来。" />
      </>
    )
  }
  if (!account) {
    return (
      <>
        <NavBar title="战报" back />
        <div className="page__body">
          <EmptyState icon="heart" title="先登录" desc="登录后查看战报。" />
        </div>
      </>
    )
  }
  if (!battle) {
    return (
      <>
        <NavBar title="战报" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载战报" />}
        </div>
      </>
    )
  }

  const attackerWon = battle.winnerSide === 'attacker'
  const aName = battle.attacker.pet?.name ?? '——'
  const dName = battle.defender.pet?.name ?? battle.defender.user.name ?? '——'

  return (
    <>
      <NavBar title="战报" back />
      <div className="page__body pets-page">
        <div className={`card pet-battle-head ${attackerWon ? 'pet-battle-head--win' : ''}`}>
          <div className="pet-battle-side">
            <span className={attackerWon ? 'pet-battle-side__win' : 'faint'}>
              {attackerWon ? '胜' : '败'}
            </span>
            <span className="pet-battle-side__name">{aName}</span>
            <span className="t-caption faint">{battle.attacker.user.name}</span>
          </div>
          <span className="pet-battle-vs">VS</span>
          <div className="pet-battle-side">
            <span className={!attackerWon ? 'pet-battle-side__win' : 'faint'}>
              {!attackerWon ? '胜' : '败'}
            </span>
            <span className="pet-battle-side__name">{dName}</span>
            <span className="t-caption faint">{battle.defender.user.name}</span>
          </div>
        </div>

        {battle.reward ? (
          <div className="card pet-battle-reward">
            胜者奖励：经验 +{battle.reward.exp}
            {battle.reward.points ? ` · 积分 +${battle.reward.points}` : ''}
          </div>
        ) : null}

        {battle.attacker.pet && battle.attacker.pet.status === 'dead' ? (
          <div className="card pet-dead" style={{ marginTop: 10 }}>
            <p className="pet-dead__title">你的灵宠在战斗中死亡了</p>
            <p className="t-caption faint">使用「复活卡」可以让它复活，灵宠不会消失。</p>
            <Link to={`/pets/${battle.attacker.pet.id}`} className="btn btn--primary" style={{ marginTop: 8 }}>
              去灵宠详情用复活卡复活
            </Link>
          </div>
        ) : null}

        <p className="t-caption faint" style={{ marginTop: 10 }}>
          {formatDateTime(battle.createdAt)} · 共 {battle.log.rounds.length} 回合
          {battle.log.rounds.length >= battle.log.maxRounds ? '（到上限按剩余血量判）' : ''}
        </p>

        <h2 className="section__title">回合战报</h2>
        <div className="pet-battle-log">
          {battle.log.rounds.map((r, i) => (
            <div key={i} className="pet-battle-round">
              <span className="pet-battle-round__n t-num">#{r.round}</span>
              <span className="grow">
                {r.side === 'attacker' ? battle.attacker.user.name : battle.defender.user.name}{' '}
                {r.side === 'attacker' ? aName : dName} 造成{' '}
                <strong>{r.damage}</strong> 伤害
              </span>
              <span className="t-caption faint t-num">
                {r.hpAttacker} : {r.hpDefender}
              </span>
            </div>
          ))}
        </div>

        <p className="t-caption faint" style={{ marginTop: 16 }}>
          <Link to="/pets" className="linklike">
            返回灵宠
          </Link>
          {' · '}
          <Link to="/pets/rank" className="linklike">
            看榜单
          </Link>
        </p>
      </div>
    </>
  )
}
