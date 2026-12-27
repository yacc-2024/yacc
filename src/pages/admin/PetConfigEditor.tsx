import { useEffect, useMemo, useState } from 'react'
import type { PetItemView, PetSpeciesAdmin } from '../../lib/api'
import {
  FORM_LABEL,
  MOOD_LABEL,
  QUEST_LABEL,
  RARITY_LABEL,
  RARITY_ORDER,
} from '../pets/shared'

const STAT_LABEL: Record<string, string> = { atk: '攻击', def: '防御', hp: '血量', intel: '智力' }
const EVENT_LABEL: Record<string, string> = {
  nothing: '无事发生',
  find: '发现',
  mishap: '意外',
  boon: '仙缘',
}

const FIELD_LABEL: Record<string, string> = {
  'gacha.singleCost': '单抽所需积分',
  'gacha.tenCost': '十连抽所需积分',
  'gacha.tenAbandonRefundRate': '十连全部放弃返还比例',
  'gacha.tenPity': '十连保底品质',
  'level.expPerLevel': '升级经验系数',
  'level.growthRate': '升级成长率',
  'level.roomOpenLevel': '小窝开放等级',
  'level.earlyExpBoost': '前期经验加成（1 = 最高 +100%）',
  'level.earlyExpBoostMaxLevel': '前期加成衰减到 0 的等级',
  'level.expLevelExponent': '经验等级指数（<1 后期变慢）',
  'elements.counterBonus': '元素克制加成',
  'actions.meditate.energy': '冥想 · 基础耗精力',
  'actions.meditate.cooldownSec': '冥想 · 冷却秒',
  'actions.meditate.intelMin': '冥想 · 加智力下限',
  'actions.meditate.intelMax': '冥想 · 加智力上限',
  'actions.meditate.expMul': '冥想 · 经验倍率',
  'actions.train.energy': '修炼 · 基础耗精力',
  'actions.train.cooldownSec': '修炼 · 冷却秒',
  'actions.train.atkMin': '修炼 · 加攻击下限',
  'actions.train.atkMax': '修炼 · 加攻击上限',
  'actions.train.expMul': '修炼 · 经验倍率',
  'actions.explore.energy': '探险 · 基础耗精力',
  'actions.explore.cooldownSec': '探险 · 冷却秒',
  'actions.explore.expMul': '探险 · 经验倍率',
  'energy.initial': '初始精力',
  'energy.max': '精力上限（统一 100）',
  'energy.regenMinutes': '精力恢复间隔（分钟 / 点）',
  'energyCost.perLevelDiscount': '每级精力折扣',
  'energyCost.minRatio': '精力折扣最低比例',
  'energyBuff.chance': '灵光护体 · 触发概率',
  'energyBuff.multiplier': '灵光护体 · 经验倍率',
  'energyBuff.minutes': '灵光护体 · 持续分钟',
  'slots.max': '小窝最大格数',
  'slots.unlockCost': '小窝扩位费用表（逗号分隔）',
  'battle.dailyLimit': '每日对战次数',
  'battle.sameOpponentPerDay': '同一对手每日次数',
  'battle.maxRounds': '对战最大回合',
  'battle.defenseFactor': '防御减伤系数',
  'battle.damageScale': '伤害倍率',
  'battle.randMin': '伤害随机下限',
  'battle.randMax': '伤害随机上限',
  'battle.winExpMul': '胜利经验倍率',
  'battle.winPoints': '胜利积分',
  'deify.minLevel': '封神最低等级',
  'deify.minPower': '封神最低战力',
  'naming.maxLength': '名字最大长度',
  'starter.free': '首只灵宠免费',
  'checkin.points': '每次签到积分',
}

for (const r of RARITY_ORDER) {
  FIELD_LABEL[`gacha.rates.${r}`] = `${RARITY_LABEL[r]}概率（0~1）`
  FIELD_LABEL[`level.caps.${r}`] = `${RARITY_LABEL[r]}等级上限（0 = 不限）`
  for (const st of ['atk', 'def', 'hp', 'intel']) {
    FIELD_LABEL[`stats.initialRanges.${r}.${st}`] = `${RARITY_LABEL[r]} · ${STAT_LABEL[st]}区间`
  }
}
for (const [k, label] of Object.entries(FORM_LABEL)) {
  if (k !== 'infant') FIELD_LABEL[`forms.${k}`] = `${label}等级`
}
for (const [k, label] of Object.entries(MOOD_LABEL)) {
  FIELD_LABEL[`mood.weights.${k}`] = `心情「${label}」权重`
  FIELD_LABEL[`mood.multipliers.${k}`] = `心情「${label}」倍率`
}

const GROUP_LABEL: Record<string, string> = {
  gacha: '抽奖与品质概率',
  power: '战力公式',
  stats: '初始四维区间',
  level: '等级与升级',
  forms: '形态等级阈值',
  actions: '行动',
  energy: '精力',
  energyCost: '精力 · 等级折扣',
  energyBuff: '灵光护体（精高丹增益）',
  exploreEvents: '探索事件概率',
  mood: '心情',
  battle: '对战',
  deify: '封神',
  slots: '灵宠小窝',
  naming: '命名',
  elements: '元素克制',
  quests: '新手任务',
  starter: '首只灵宠',
}

const GROUP_ORDER = [
  'gacha',
  'power',
  'stats',
  'level',
  'forms',
  'actions',
  'energy',
  'energyCost',
  'energyBuff',
  'exploreEvents',
  'mood',
  'battle',
  'deify',
  'slots',
  'naming',
  'elements',
  'quests',
  'starter',
]

interface Entry {
  path: string
  value: unknown
}

function flattenValues(obj: unknown, prefix = ''): Entry[] {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return []
  const out: Entry[] = []
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const p = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'number' || typeof v === 'boolean') {
      out.push({ path: p, value: v })
    } else if (typeof v === 'string') {
      if (p === 'gacha.tenPity') out.push({ path: p, value: v })
    } else if (Array.isArray(v)) {
      if (v.every((x) => typeof x === 'number')) out.push({ path: p, value: v })
      else if (v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
        v.forEach((x, i) => out.push(...flattenValues(x, `${p}.${i}`)))
      }
    } else if (v && typeof v === 'object') {
      out.push(...flattenValues(v, p))
    }
  }
  return out
}

function NumField({
  label,
  value,
  onCommit,
  hint,
}: {
  label: string
  value: number
  onCommit: (n: number) => void
  hint?: string
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText(String(value))
  }, [value])
  const commit = () => {
    const n = Number(text)
    if (Number.isFinite(n)) onCommit(n)
    else setText(String(value))
  }
  return (
    <label className="pet-edit-field">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        step="any"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
      {hint ? <span className="t-caption faint">{hint}</span> : null}
    </label>
  )
}

function CsvNumberField({
  label,
  value,
  onCommit,
}: {
  label: string
  value: number[]
  onCommit: (v: number[]) => void
}) {
  const [text, setText] = useState(value.join(', '))
  useEffect(() => {
    setText(value.join(', '))
  }, [value])
  const commit = () => {
    const nums = text
      .split(/[,，\s]+/)
      .filter(Boolean)
      .map(Number)
    if (nums.length > 0 && nums.every(Number.isFinite)) onCommit(nums)
    else setText(value.join(', '))
  }
  return (
    <label className="pet-edit-field">
      <span>{label}</span>
      <input
        className="input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
      <span className="t-caption faint">逗号分隔的一组数字</span>
    </label>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card pet-config-section">
      <h3 className="pet-config-section__title">{title}</h3>
      {hint ? (
        <p className="t-caption faint" style={{ marginBottom: 8 }}>
          {hint}
        </p>
      ) : null}
      <div className="pet-edit-grid">{children}</div>
    </section>
  )
}

export interface PetConfigEditorProps {
  configText: string
  onChange: (text: string) => void
  items: PetItemView[] | null
  species: PetSpeciesAdmin[] | null
  saving: boolean
  onSave: () => void
  loading: boolean
}

export function PetConfigEditor({
  configText,
  onChange,
  items,
  species,
  saving,
  onSave,
  loading,
}: PetConfigEditorProps) {
  const parsed = useMemo(() => {
    try {
      return JSON.parse(configText)
    } catch {
      return null
    }
  }, [configText])
  const [advanced, setAdvanced] = useState(false)

  if (loading) {
    return <p className="t-caption faint">正在加载配置…</p>
  }

  if (!parsed || typeof parsed !== 'object') {
    return (
      <div>
        <p className="t-caption" style={{ color: 'var(--danger)' }}>
          JSON 格式有误，请先修正再保存：
        </p>
        <textarea
          className="input pet-admin-json"
          value={configText}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          rows={22}
        />
        <button type="button" className="btn btn--primary" disabled={saving} onClick={onSave} style={{ marginTop: 12 }}>
          保存配置
        </button>
      </div>
    )
  }

  const cfg = parsed as Record<string, any>
  const setPath = (path: string, value: unknown) => {
    try {
      const c = JSON.parse(configText)
      const parts = path.split('.')
      let cur = c
      for (let i = 0; i < parts.length - 1; i += 1) {
        cur = cur[parts[i]]
        if (cur === undefined || cur === null) return
      }
      cur[parts[parts.length - 1]] = value
      onChange(JSON.stringify(c, null, 2))
    } catch {
      /* ignore */
    }
  }

  const labelFor = (path: string): string => {
    if (FIELD_LABEL[path]) return FIELD_LABEL[path]
    const q = /^quests\.(\d+)\.(exp|need)$/.exec(path)
    if (q) {
      const key = cfg.quests?.[Number(q[1])]?.key
      return `${QUEST_LABEL[key] ?? key ?? `任务 ${Number(q[1]) + 1}`} · ${q[2] === 'exp' ? '经验' : '次数'}`
    }
    const ev = /^exploreEvents\.(\d+)\.chance$/.exec(path)
    if (ev) {
      const kind = cfg.exploreEvents?.[Number(ev[1])]?.kind
      return `探索事件「${EVENT_LABEL[kind] ?? kind}」概率`
    }
    return path
  }

  const entries = flattenValues(parsed).filter(
    (e) =>
      e.path !== 'balanceVersion' &&
      !e.path.startsWith('checkin.') &&
      !e.path.startsWith('randomEvents.') &&
      !e.path.startsWith('pity.'),
  )
  const groups: Record<string, Entry[]> = {}
  for (const e of entries) {
    const g = e.path.split('.')[0]
    if (!groups[g]) groups[g] = []
    groups[g].push(e)
  }
  const orderedGroups = [
    ...GROUP_ORDER.filter((g) => groups[g]),
    ...Object.keys(groups).filter((g) => !GROUP_ORDER.includes(g)),
  ]

  const chkItems: Array<{ itemId: string; count: number }> = Array.isArray(cfg.checkin?.items)
    ? cfg.checkin.items
    : []
  const itemOptions = items ?? []
  const updateCheckinItems = (next: Array<{ itemId: string; count: number }>) => setPath('checkin.items', next)

  const renderField = (e: Entry) => {
    if (typeof e.value === 'number') {
      return (
        <NumField
          key={e.path}
          label={labelFor(e.path)}
          value={e.value}
          onCommit={(n) => setPath(e.path, n)}
        />
      )
    }
    if (typeof e.value === 'boolean') {
      return (
        <label key={e.path} className="pet-edit-checks">
          <input
            type="checkbox"
            checked={e.value}
            onChange={(ev) => setPath(e.path, ev.target.checked)}
          />{' '}
          {labelFor(e.path)}
        </label>
      )
    }
    if (Array.isArray(e.value)) {
      return (
        <CsvNumberField
          key={e.path}
          label={labelFor(e.path)}
          value={e.value as number[]}
          onCommit={(v) => setPath(e.path, v)}
        />
      )
    }
    if (e.path === 'gacha.tenPity') {
      return (
        <label key={e.path} className="pet-edit-field">
          <span>{labelFor(e.path)}</span>
          <select
            className="input"
            value={String(e.value ?? '')}
            onChange={(ev) => setPath(e.path, ev.target.value || null)}
          >
            <option value="">不设保底</option>
            {RARITY_ORDER.map((r) => (
              <option key={r} value={r}>
                {RARITY_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      )
    }
    return null
  }

  const rateSum = RARITY_ORDER.reduce((s, r) => s + (Number(cfg.gacha?.rates?.[r]) || 0), 0)

  return (
    <div className="pet-config-editor">
      <div className="pet-config-savebar">
        <button type="button" className="btn btn--primary" disabled={saving} onClick={onSave}>
          {saving ? '保存中…' : '保存数值配置'}
        </button>
        <span className="t-caption faint">改完点这里保存，保存后立即生效</span>
      </div>

      <Section
        title="每日签到奖励"
        hint="签到获得的积分和道具（可增删任意道具，数量也能改）。"
      >
        <NumField
          label="每次签到积分"
          value={Number(cfg.checkin?.points ?? 0)}
          onCommit={(n) => setPath('checkin.points', n)}
        />
        <div className="pet-checkin-items-editor" style={{ gridColumn: '1 / -1' }}>
          {chkItems.map((it, i) => (
            <div key={i} className="pet-checkin-item-row">
              <select
                className="input"
                value={it.itemId}
                onChange={(e) => {
                  const next = chkItems.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x))
                  updateCheckinItems(next)
                }}
              >
                {itemOptions.length === 0 ? <option value={it.itemId}>{it.itemId}</option> : null}
                {itemOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                    {opt.active ? '' : '（已下架）'}
                  </option>
                ))}
              </select>
              <input
                className="input pet-checkin-count"
                type="number"
                min={0}
                value={it.count}
                onChange={(e) => {
                  const next = chkItems.map((x, j) =>
                    j === i ? { ...x, count: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : x,
                  )
                  updateCheckinItems(next)
                }}
              />
              <button
                type="button"
                className="linklike"
                onClick={() => updateCheckinItems(chkItems.filter((_, j) => j !== i))}
              >
                删除
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() =>
              updateCheckinItems([
                ...chkItems,
                { itemId: itemOptions.find((x) => x.active)?.id ?? itemOptions[0]?.id ?? 'exp_pill', count: 1 },
              ])
            }
          >
            + 添加一个签到奖励道具
          </button>
        </div>
      </Section>

      <Section
        title="抽卡保底"
        hint="累计抽数来自已完成的抽取（单抽 1 次、十连 10 次）；达到后在抽卡页面领取。下方的可选灵宠不选=该品质的全部品种。"
      >
        <label className="pet-edit-checks">
          <input
            type="checkbox"
            checked={Boolean(cfg.pity?.enabled)}
            onChange={(e) => setPath('pity.enabled', e.target.checked)}
          />{' '}
          启用抽卡保底
        </label>
        <NumField
          label="随机保底：每多少抽"
          value={Number(cfg.pity?.randomEvery ?? 100)}
          onCommit={(n) => setPath('pity.randomEvery', Math.max(1, Math.floor(n)))}
        />
        <label className="pet-edit-field">
          <span>随机保底品质</span>
          <select
            className="input"
            value={String(cfg.pity?.randomRarity ?? 'collection')}
            onChange={(e) => setPath('pity.randomRarity', e.target.value)}
          >
            {RARITY_ORDER.map((r) => (
              <option key={r} value={r}>
                {RARITY_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <NumField
          label="自选保底：每多少抽"
          value={Number(cfg.pity?.selectEvery ?? 150)}
          onCommit={(n) => setPath('pity.selectEvery', Math.max(1, Math.floor(n)))}
        />
        <label className="pet-edit-field">
          <span>自选保底品质</span>
          <select
            className="input"
            value={String(cfg.pity?.selectRarity ?? 'collection')}
            onChange={(e) => setPath('pity.selectRarity', e.target.value)}
          >
            {RARITY_ORDER.map((r) => (
              <option key={r} value={r}>
                {RARITY_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <SpeciesPoolPicker
        title="随机保底可选灵宠（不选=该品质全部）"
        ids={Array.isArray(cfg.pity?.randomSpeciesIds) ? cfg.pity.randomSpeciesIds : []}
        species={species ?? []}
        onChange={(ids) => setPath('pity.randomSpeciesIds', ids)}
      />
      <SpeciesPoolPicker
        title="自选保底可选灵宠（不选=该品质全部）"
        ids={Array.isArray(cfg.pity?.selectSpeciesIds) ? cfg.pity.selectSpeciesIds : []}
        species={species ?? []}
        onChange={(ids) => setPath('pity.selectSpeciesIds', ids)}
      />

      <RandomEventsEditor
        chance={Number(cfg.randomEvents?.chance ?? 0)}
        cooldownMinutes={Number(cfg.randomEvents?.cooldownMinutes ?? 0)}
        events={Array.isArray(cfg.randomEvents?.events) ? cfg.randomEvents.events : []}
        onChangeChance={(n) => setPath('randomEvents.chance', n)}
        onChangeCooldownMinutes={(n) => setPath('randomEvents.cooldownMinutes', n)}
        onChangeEvents={(next) => setPath('randomEvents.events', next)}
      />

      {orderedGroups.map((g) => (
        <Section
          key={g}
          title={GROUP_LABEL[g] ?? g}
          hint={g === 'gacha' ? `五档概率合计：${rateSum.toFixed(4)}（应等于 1）` : undefined}
        >
          {groups[g].map((e) => renderField(e))}
        </Section>
      ))}

      <details
        className="card pet-config-advanced"
        open={advanced}
        onToggle={(e) => setAdvanced((e.target as HTMLDetailsElement).open)}
      >
        <summary>高级：直接编辑 JSON（可改全部字段）</summary>
        <textarea
          className="input pet-admin-json"
          value={configText}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          rows={22}
          style={{ marginTop: 10 }}
        />
      </details>

      <div className="pet-config-savebar">
        <button type="button" className="btn btn--primary" disabled={saving} onClick={onSave}>
          {saving ? '保存中…' : '保存数值配置'}
        </button>
      </div>
    </div>
  )
}


type RandomEventRow = {
  id?: string
  name?: string
  kind?: string
  weight?: number
  text?: string
  options?: string[]
  answer?: number
  outcome?: { name?: string; expMul?: number; minutes?: number }
  success?: { name?: string; expMul?: number; minutes?: number }
  failure?: { name?: string; expMul?: number; minutes?: number }
}

function OutcomeEditor({
  label,
  outcome,
  onChange,
}: {
  label: string
  outcome: RandomEventRow['outcome']
  onChange: (o: NonNullable<RandomEventRow['outcome']>) => void
}) {
  const o = { name: outcome?.name ?? '', expMul: outcome?.expMul ?? 1, minutes: outcome?.minutes ?? 60 }
  return (
    <div className="pet-event-outcome">
      <p className="t-caption faint">{label}</p>
      <div className="pet-edit-grid">
        <label className="pet-edit-field">
          <span>效果名</span>
          <input
            className="input"
            value={o.name}
            onChange={(e) => onChange({ ...o, name: e.target.value })}
          />
        </label>
        <NumField
          label="经验倍率"
          value={Number(o.expMul)}
          onCommit={(n) => onChange({ ...o, expMul: n })}
        />
        <NumField
          label="持续分钟"
          value={Number(o.minutes)}
          onCommit={(n) => onChange({ ...o, minutes: n })}
        />
      </div>
    </div>
  )
}

function RandomEventsEditor({
  chance,
  cooldownMinutes,
  events,
  onChangeChance,
  onChangeCooldownMinutes,
  onChangeEvents,
}: {
  chance: number
  cooldownMinutes: number
  events: RandomEventRow[]
  onChangeChance: (n: number) => void
  onChangeCooldownMinutes: (n: number) => void
  onChangeEvents: (next: RandomEventRow[]) => void
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(null)
  const update = (i: number, patch: Partial<RandomEventRow>) =>
    onChangeEvents(events.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  const remove = (i: number) => onChangeEvents(events.filter((_, j) => j !== i))
  const add = () =>
    onChangeEvents([
      ...events,
      {
        id: `event_${Date.now().toString(36)}`,
        name: '新随机事件',
        kind: 'buff',
        weight: 10,
        text: '',
        options: [],
        answer: 0,
        outcome: { name: '小有感悟', expMul: 1.3, minutes: 60 },
      },
    ])

  return (
    <>
      <Section
        title={`随机事件（${events.length} 个）`}
        hint="每次行动按概率触发，再按权重抽一个事件；点「编辑」展开内容。"
      >
        <NumField label="每次行动触发概率（0~1）" value={chance} onCommit={onChangeChance} />
        <NumField
          label="同一灵宠重复事件冷却（分钟，0=不限）"
          value={cooldownMinutes}
          onCommit={onChangeCooldownMinutes}
        />
      </Section>

      <div className="pet-event-list">
        {events.map((ev, i) => {
          const open = openIdx === i
          const kindLabel = ev.kind === 'quiz' ? '问答' : ev.kind === 'buff' ? '增益' : '减益'
          return (
            <div key={ev.id ?? i} className="card pet-event-card">
              <div className="pet-event-card__header">
                <span className="pet-event-card__name">{ev.name || '未命名事件'}</span>
                <span className={`pet-event-chip pet-event-chip--${ev.kind ?? 'buff'}`}>{kindLabel}</span>
                <span className="t-caption faint">权重 {ev.weight ?? 1}</span>
                <button
                  type="button"
                  className="btn btn--ghost pet-event-card__toggle"
                  onClick={() => setOpenIdx(open ? null : i)}
                >
                  {open ? '收起' : '编辑'}
                </button>
                <button
                  type="button"
                  className="linklike"
                  onClick={() => {
                    remove(i)
                    if (open) setOpenIdx(null)
                  }}
                >
                  删除
                </button>
              </div>

              {open ? (
                <div className="pet-event-card__body">
                  <div className="pet-event-card__top">
                    <label className="pet-edit-field">
                      <span>名称</span>
                      <input
                        className="input"
                        value={ev.name ?? ''}
                        onChange={(e) => update(i, { name: e.target.value })}
                      />
                    </label>
                    <label className="pet-edit-field">
                      <span>类型</span>
                      <select
                        className="input"
                        value={ev.kind ?? 'buff'}
                        onChange={(e) => update(i, { kind: e.target.value })}
                      >
                        <option value="quiz">问答</option>
                        <option value="buff">直接增益</option>
                        <option value="debuff">直接减益</option>
                      </select>
                    </label>
                    <NumField
                      label="权重"
                      value={Number(ev.weight ?? 1)}
                      onCommit={(n) => update(i, { weight: n })}
                    />
                  </div>

                  <label className="pet-edit-field">
                    <span>{ev.kind === 'quiz' ? '题目' : '事件描述'}</span>
                    <textarea
                      className="input"
                      rows={2}
                      value={ev.text ?? ''}
                      onChange={(e) => update(i, { text: e.target.value })}
                    />
                  </label>

                  {ev.kind === 'quiz' ? (
                    <>
                      <label className="pet-edit-field">
                        <span>选项（每行一个）</span>
                        <textarea
                          className="input"
                          rows={4}
                          value={(ev.options ?? []).join('\n')}
                          onChange={(e) =>
                            update(i, {
                              options: e.target.value
                                .split('\n')
                                .map((x) => x.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                      </label>
                      <NumField
                        label="正确答案（第几项，从 1 开始）"
                        value={Number(ev.answer ?? 0) + 1}
                        onCommit={(n) => update(i, { answer: Math.max(0, Math.floor(n) - 1) })}
                      />
                      <OutcomeEditor
                        label="答对 · 增益"
                        outcome={ev.success}
                        onChange={(o) => update(i, { success: o })}
                      />
                      <OutcomeEditor
                        label="答错 · 减益"
                        outcome={ev.failure}
                        onChange={(o) => update(i, { failure: o })}
                      />
                    </>
                  ) : (
                    <OutcomeEditor
                      label={ev.kind === 'buff' ? '增益效果' : '减益效果'}
                      outcome={ev.outcome}
                      onChange={(o) => update(i, { outcome: o })}
                    />
                  )}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      <div>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => {
            add()
            setOpenIdx(events.length)
          }}
        >
          + 添加随机事件
        </button>
      </div>
    </>
  )
}


function SpeciesPoolPicker({
  title,
  ids,
  species,
  onChange,
}: {
  title: string
  ids: string[]
  species: PetSpeciesAdmin[]
  onChange: (ids: string[]) => void
}) {
  const [q, setQ] = useState('')
  const active = species.filter((sp) => sp.active)
  const query = q.trim().toLowerCase()
  const shown = active.filter((sp) => !query || sp.name.toLowerCase().includes(query))

  return (
    <details className="pet-pity-picker">
      <summary>
        {title} · 已选 {ids.length > 0 ? `${ids.length} 只` : '默认'}
      </summary>
      <div className="pet-pity-picker__body">
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input"
            placeholder="搜索品种名"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {ids.length > 0 ? (
            <button type="button" className="linklike" onClick={() => onChange([])}>
              清空（改用该品质全部）
            </button>
          ) : null}
        </div>
        <div className="pet-pity-picker__list">
          {shown.map((sp) => (
            <label key={sp.id} className="pet-pity-picker__item">
              <input
                type="checkbox"
                checked={ids.includes(sp.id)}
                onChange={(e) => {
                  if (e.target.checked) onChange([...ids, sp.id])
                  else onChange(ids.filter((x) => x !== sp.id))
                }}
              />{' '}
              {sp.name}
              <span className="t-caption faint">
                {' '}
                {sp.rarity ? RARITY_LABEL[sp.rarity] ?? sp.rarity : '通用'}
              </span>
            </label>
          ))}
          {shown.length === 0 ? <p className="t-caption faint">没有匹配的品种。</p> : null}
        </div>
      </div>
    </details>
  )
}
