import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, useConfirm } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetMeData } from '../../lib/api'
import {
  ACTION_LABEL,
  GENDER_LABEL,
  elementLabel,
  formLabel,
  moodLabel,
  rarityLabel,
} from './shared'
import { PetArt } from './PetArt'

const ACTIONS: Array<{
  kind: 'meditate' | 'train' | 'explore'
  desc: string
}> = [
  { kind: 'meditate', desc: '涨智力 + 经验' },
  { kind: 'train', desc: '涨攻击或防御 + 经验' },
  { kind: 'explore', desc: '经验为主 + 随机事件' },
]

export function PetDetail() {
  const { id } = useParams<{ id: string }>()
  const { account, mode, toast } = useApp()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const [data, setData] = useState<PetMeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [nameDraft, setNameDraft] = useState('')

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) return
    try {
      const next = await api.petsMe()
      setData(next)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }, [mode, account])

  useEffect(() => {
    void load()
  }, [load])
  usePageRefresh(load)

  const pet = data?.pets.find((p) => p.id === id)

  useEffect(() => {
    if (pet) setNameDraft(pet.name)
  }, [pet?.id, pet?.name])

  if (mode !== 'online') {
    return (
      <>
        <NavBar title="灵宠详情" back />
        <EmptyState icon="heart" title="离线模式没有灵宠" desc="连上服务器后再来。" />
      </>
    )
  }
  if (!data) {
    return (
      <>
        <NavBar title="灵宠详情" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载" />}
        </div>
      </>
    )
  }
  if (!pet) {
    return (
      <>
        <NavBar title="灵宠详情" back />
        <div className="page__body">
          <EmptyState icon="heart" title="找不到这只灵宠" desc="它可能被放生了。" />
        </div>
      </>
    )
  }

  const cfg = data.config
  const atCap = pet.expNext === null
  const expPct = atCap ? 100 : pet.expNext ? Math.min(100, (pet.exp / pet.expNext) * 100) : 0
  const energy = pet.energy ?? 0
  const energyMax = pet.energyMax ?? 0
  const energyPct = energyMax > 0 ? Math.min(100, (energy / energyMax) * 100) : 0
  const firstBattle = data.quests.find((q) => q.key === 'first_battle')

  const runAction = async (kind: 'meditate' | 'train' | 'explore') => {
    if (!pet) return
    setBusy(true)
    try {
      const res = await api.petsAction(pet.id, kind)
      const parts: string[] = []
      if (typeof res.gains.exp === 'number') parts.push(`经验 +${res.gains.exp}`)
      if (typeof res.gains.intel === 'number') parts.push(`智力 +${res.gains.intel}`)
      if (typeof res.gains.atk === 'number') parts.push(`攻击 +${res.gains.atk}`)
      if (typeof res.gains.def === 'number') parts.push(`防御 +${res.gains.def}`)
      if (typeof res.gains.hp === 'number') parts.push(`血量 +${res.gains.hp}`)
      toast(parts.length ? `${ACTION_LABEL[kind]}：${parts.join('，')}` : `${ACTION_LABEL[kind]}完成`)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '行动失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const rename = async () => {
    if (!pet) return
    const next = nameDraft.trim()
    if (!next || next === pet.name) return
    setBusy(true)
    try {
      await api.petsRename(pet.id, next)
      toast('已改名')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '改名失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const toggleShown = async () => {
    if (!pet) return
    setBusy(true)
    try {
      await api.petsDisplay(pet.id, !pet.shown)
      toast(pet.shown ? '已取消展示' : '已设为展示灵宠')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const release = async () => {
    if (!pet) return
    const yes = await confirm({
      title: `放生「${pet.name}」？`,
      message: '放生后这只灵宠会永久消失，不能恢复。',
      confirmText: '确认放生',
    })
    if (!yes) return
    setBusy(true)
    try {
      await api.petsRelease(pet.id)
      toast('已放生')
      navigate('/pets')
    } catch (err) {
      toast(err instanceof Error ? err.message : '放生失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const trialBattle = async () => {
    if (!pet) return
    setBusy(true)
    try {
      const res = await api.petsTrialBattle(pet.id)
      navigate(`/pets/battle/${res.id}`)
    } catch (err) {
      toast(err instanceof Error ? err.message : '挑战失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar title={pet.name} back />
      <div className="page__body pets-page">
        <div className={`pet-hero pet-hero--${pet.rarity}`}>
          <PetArt pet={pet} className="pet-hero__glyph" />
          <div className="pet-hero__info">
            <p className="pet-hero__name">{pet.name}</p>
            <p className="t-caption">
              {rarityLabel(pet.rarity)} · {formLabel(pet.form)} · Lv.{pet.level}
            </p>
            <p className="t-caption faint">
              {GENDER_LABEL[pet.gender] ?? pet.gender} · {elementLabel(pet.element)}系 · 心情{' '}
              {moodLabel(pet.mood)}
              {pet.species?.name ? ` · 品种 ${pet.species.name}` : ''}
            </p>
            <p className="pet-hero__power">战力 {pet.power}</p>
            {pet.deifiedAt ? <span className="pet-card__badge">已封神</span> : null}
            {pet.status === 'dead' ? <span className="pet-card__badge">已死亡</span> : null}
            {pet.shown ? <span className="pet-card__badge">展示中</span> : null}
          </div>
        </div>

        {pet.status === 'dead' ? (
          <div className="card pet-dead">
            <p className="pet-dead__title">这只灵宠已经死亡</p>
            <p className="t-caption faint">它不会消失，等「复活丹」做好之后可以复活。</p>
          </div>
        ) : null}

        <div className="card pet-bars">
          <div className="pet-bar-row">
            <span className="pet-bar-row__label">经验</span>
            <span className="pet-bar">
              <span className="pet-bar__fill" style={{ width: `${expPct}%` }} />
            </span>
            <span className="t-num pet-bar-row__num">
              {atCap ? '已满级' : `${pet.exp}/${pet.expNext}`}
            </span>
          </div>
          <div className="pet-bar-row">
            <span className="pet-bar-row__label">精力</span>
            <span className="pet-bar">
              <span className="pet-bar__fill pet-bar__fill--energy" style={{ width: `${energyPct}%` }} />
            </span>
            <span className="t-num pet-bar-row__num">
              {energy}/{energyMax}
            </span>
          </div>
        </div>

        <div className="pet-stats">
          <div className="pet-stat">
            <span className="pet-stat__num t-num">{pet.atk}</span>
            <span className="pet-stat__label">攻击</span>
          </div>
          <div className="pet-stat">
            <span className="pet-stat__num t-num">{pet.def}</span>
            <span className="pet-stat__label">防御</span>
          </div>
          <div className="pet-stat">
            <span className="pet-stat__num t-num">{pet.hp}</span>
            <span className="pet-stat__label">血量</span>
          </div>
          <div className="pet-stat">
            <span className="pet-stat__num t-num">{pet.intel}</span>
            <span className="pet-stat__label">智力</span>
          </div>
        </div>

        <h2 className="section__title">行动</h2>
        <div className="pet-actions">
          {ACTIONS.map(({ kind, desc }) => (
            <button
              key={kind}
              type="button"
              className="card pet-action"
              disabled={busy || pet.status === 'dead'}
              onClick={() => void runAction(kind)}
            >
              <span className="pet-action__name">{ACTION_LABEL[kind]}</span>
              <span className="pet-action__desc">{desc}</span>
              <span className="pet-action__cost">
                精力 -{cfg.actions[kind]?.energy ?? '?'} · 冷却{' '}
                {Math.round((cfg.actions[kind]?.cooldownSec ?? 0) / 60)} 分钟
              </span>
            </button>
          ))}
        </div>

        {firstBattle && !firstBattle.completed && pet.status !== 'dead' ? (
          <div className="card pet-trial">
            <p className="grow t-caption">新手任务「首次对战」：先拿试炼木桩练练手</p>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void trialBattle()}>
              挑战试炼木桩
            </button>
          </div>
        ) : null}

        <h2 className="section__title">设置</h2>
        <div className="card pet-settings">
          <div className="pet-setting-row">
            <span className="grow">改名</span>
            <input
              className="input"
              value={nameDraft}
              maxLength={cfg.naming.maxLength}
              onChange={(e) => setNameDraft(e.target.value)}
            />
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy || !nameDraft.trim() || nameDraft === pet.name}
              onClick={() => void rename()}
            >
              保存
            </button>
          </div>
          <div className="pet-setting-row">
            <span className="grow">在个人主页展示</span>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void toggleShown()}>
              {pet.shown ? '取消展示' : '设为展示'}
            </button>
          </div>
          <div className="pet-setting-row">
            <span className="grow">放生</span>
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void release()}>
              放生
            </button>
          </div>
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
