import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState, Sheet, useConfirm } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetMeData, type PetQuiz } from '../../lib/api'
import {
  ACTION_LABEL,
  GENDER_LABEL,
  BUFF_LABEL,
  energyCostFor,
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
  const [quiz, setQuiz] = useState<PetQuiz | null>(null)
  const [answering, setAnswering] = useState(false)

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) return
    try {
      const next = await api.petsMe()
      if (next.pity?.autoGranted?.length) {
        toast(
          `随机保底自动发放：${next.pity.autoGranted.map((p) => `「${p.name}」`).join('、')}`,
        )
      }
      setData(next)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    }
  }, [mode, account, toast])

  useEffect(() => {
    void load()
  }, [load])
  usePageRefresh(load)

  useEffect(() => {
    if (!data) return
    const pending = data.quizzes?.find((q) => q.petId === id)
    if (pending) setQuiz((prev) => (prev && prev.id === pending.id ? prev : pending))
  }, [data, id])

  const pet = data?.pets.find((p) => p.id === id)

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
  const reviveCount =
    (data.inventory ?? []).find((x) => x.itemId === 'revive_card')?.count ?? 0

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
      if (res.event?.type === 'effect') {
        parts.push(`随机事件「${res.event.name}」${res.event.kind === 'buff' ? '增益' : '减益'}`)
      }
      toast(parts.length ? `${ACTION_LABEL[kind]}：${parts.join('，')}` : `${ACTION_LABEL[kind]}完成`)
      if (res.event?.type === 'quiz') {
        setQuiz({
          id: res.event.id,
          petId: res.event.petId,
          name: res.event.name,
          text: res.event.text,
          options: res.event.options,
        })
        toast(`触发随机事件「${res.event.name}」，请作答`)
      }
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '行动失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const answerQuiz = async (choice: number) => {
    if (!quiz) return
    setAnswering(true)
    try {
      const res = await api.petsAnswerQuiz(quiz.id, choice)
      toast(
        res.correct
          ? `答对了！获得「${res.name}」：经验 ×${res.expMul}，${res.minutes} 分钟`
          : `答错了…受到「${res.name}」：经验 ×${res.expMul}，${res.minutes} 分钟`,
      )
      setQuiz(null)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '作答失败', 'error')
    } finally {
      setAnswering(false)
    }
  }

  const revivePet = async () => {
    if (!pet) return
    setBusy(true)
    try {
      await api.petsUseItem(pet.id, 'revive_card')
      toast(`「${pet.name}」已用复活卡复活`)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '复活失败', 'error')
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
            {pet.buff ? (
              <span className="pet-card__badge">
                {BUFF_LABEL[pet.buff.kind] ?? pet.buff.kind} · 行动经验 ×{pet.buff.mult}
              </span>
            ) : null}
            {(pet.effects ?? []).map((ef, idx) => (
              <span
                key={`${ef.name}-${idx}`}
                className={`pet-card__badge${ef.kind === 'debuff' ? ' pet-effect-bad' : ''}`}
              >
                {ef.kind === 'debuff' ? '减益' : '增益'} · {ef.name} · 经验 ×{ef.expMul} · 剩{' '}
                {Math.max(1, Math.ceil((new Date(ef.until).getTime() - Date.now()) / 60_000))} 分
              </span>
            ))}
          </div>
        </div>

        {pet.status === 'dead' ? (
          <div className="card pet-dead">
            <p className="pet-dead__title">这只灵宠已经死亡</p>
            <p className="t-caption faint">
              它不会消失。使用「复活卡」可以立刻复活它。
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              {reviveCount > 0 ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy}
                  onClick={() => void revivePet()}
                >
                  使用复活卡复活（剩 {reviveCount} 张）
                </button>
              ) : (
                <Link to="/pets/shop" className="btn btn--primary">
                  去灵宠商店买复活卡
                </Link>
              )}
              <Link to="/pets/inventory" className="btn btn--ghost">
                我的仓库
              </Link>
            </div>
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

        <p className="t-caption faint" style={{ marginTop: 6 }}>
          精力每 {cfg.energy.regenMinutes} 分钟自动恢复 1 点（上限 {cfg.energy.max}）· 等级越高，行动所需精力越少
        </p>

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
                精力 -
                {energyCostFor(cfg.actions[kind]?.energy ?? 0, pet.level, cfg)} · 冷却{' '}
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
            <span className="t-caption faint">需要「改名卡」（后续开放）</span>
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

      <Sheet
        open={!!quiz}
        title={quiz?.name ?? '随机事件'}
        onClose={() => setQuiz(null)}
        footer={
          <button type="button" className="btn btn--ghost" onClick={() => setQuiz(null)}>
            稍后再答
          </button>
        }
      >
        {quiz ? (
          <>
            <p className="t-body" style={{ marginBottom: 12 }}>
              {quiz.text}
            </p>
            <div className="list">
              {quiz.options.map((opt, i) => (
                <button
                  key={i}
                  type="button"
                  className="list__row"
                  disabled={answering}
                  onClick={() => void answerQuiz(i)}
                >
                  <span className="grow" style={{ textAlign: 'left' }}>
                    {opt}
                  </span>
                </button>
              ))}
            </div>
            <p className="t-caption faint" style={{ marginTop: 10 }}>
              答对有增益，答错可能受到减益。
            </p>
          </>
        ) : null}
      </Sheet>
    </>
  )
}
