import { useState } from 'react'
import { api, type PetSpeciesAdmin, type PetView } from '../../lib/api'
import { useApp } from '../../state/AppContext'
import { useConfirm } from '../../components/ui'
import {
  ELEMENT_LABEL,
  GENDER_LABEL,
  MOOD_LABEL,
  RARITY_LABEL,
  rarityLabel,
} from '../pets/shared'

export type AdminPetRow = PetView & { owner: { name: string; uid: string } }

interface Draft {
  name: string
  gender: string
  element: string
  rarity: string
  level: string
  exp: string
  atk: string
  def: string
  hp: string
  intel: string
  energy: string
  energyMax: string
  mood: string
  status: string
  shown: boolean
  deified: boolean
  speciesId: string
  baseAtk: string
  baseDef: string
  baseHp: string
  baseIntel: string
}

function draftOf(pet: AdminPetRow): Draft {
  return {
    name: pet.name,
    gender: pet.gender,
    element: pet.element,
    rarity: pet.rarity,
    level: String(pet.level),
    exp: String(pet.exp),
    atk: String(pet.atk),
    def: String(pet.def),
    hp: String(pet.hp),
    intel: String(pet.intel),
    energy: String(pet.energy ?? 0),
    energyMax: String(pet.energyMax ?? 100),
    mood: pet.mood ?? 'normal',
    status: pet.status,
    shown: pet.shown,
    deified: Boolean(pet.deifiedAt),
    speciesId: pet.species?.id ?? '',
    baseAtk: String(pet.baseAtk ?? pet.atk),
    baseDef: String(pet.baseDef ?? pet.def),
    baseHp: String(pet.baseHp ?? pet.hp),
    baseIntel: String(pet.baseIntel ?? pet.intel),
  }
}

/** 管理员：展开调整一只灵宠的全部细节数值 */
export function PetEditForm({
  pet,
  species,
  onSaved,
}: {
  pet: AdminPetRow
  species: PetSpeciesAdmin[] | null
  onSaved: () => void
}) {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [d, setD] = useState<Draft>(() => draftOf(pet))
  const [saving, setSaving] = useState(false)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setD((prev) => ({ ...prev, [key]: value }))
  }

  const save = async () => {
    setSaving(true)
    try {
      await api.adminUpdatePet(pet.id, {
        name: d.name,
        gender: d.gender,
        element: d.element,
        rarity: d.rarity,
        level: Number(d.level),
        exp: Number(d.exp),
        atk: Number(d.atk),
        def: Number(d.def),
        hp: Number(d.hp),
        intel: Number(d.intel),
        energy: Number(d.energy),
        energyMax: Number(d.energyMax),
        mood: d.mood,
        status: d.status,
        shown: d.shown,
        deified: d.deified,
        speciesId: d.speciesId || null,
        baseAtk: Number(d.baseAtk),
        baseDef: Number(d.baseDef),
        baseHp: Number(d.baseHp),
        baseIntel: Number(d.baseIntel),
      })
      toast('已保存，战力已按新数值重算')
      onSaved()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  const revivePet = async () => {
    setSaving(true)
    try {
      await api.adminUpdatePet(pet.id, { status: 'alive' })
      toast(`已复活「${pet.name}」`)
      onSaved()
    } catch (err) {
      toast(err instanceof Error ? err.message : '复活失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  const releasePet = async () => {
    const ok = await confirm({
      title: `放生「${pet.name}」？`,
      message: `将把这只灵宠从 ${pet.owner.name}（${pet.owner.uid}）的灵宠小窝中删除，无法恢复。`,
      confirmText: '放生',
      danger: true,
    })
    if (!ok) return
    setSaving(true)
    try {
      await api.adminReleasePet(pet.id)
      toast(`已放生「${pet.name}」`)
      onSaved()
    } catch (err) {
      toast(err instanceof Error ? err.message : '放生失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  const num = (key: keyof Draft, label: string, step = 1) => (
    <label className="pet-edit-field">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        step={step}
        value={String(d[key])}
        onChange={(e) => set(key, e.target.value as never)}
      />
    </label>
  )

  return (
    <div className="pet-edit">
      <div className="pet-edit-grid">
        <label className="pet-edit-field">
          <span>名字</span>
          <input className="input" value={d.name} onChange={(e) => set('name', e.target.value)} />
        </label>

        <label className="pet-edit-field">
          <span>性别</span>
          <select className="input" value={d.gender} onChange={(e) => set('gender', e.target.value)}>
            {Object.entries(GENDER_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="pet-edit-field">
          <span>元素</span>
          <select className="input" value={d.element} onChange={(e) => set('element', e.target.value)}>
            {Object.entries(ELEMENT_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="pet-edit-field">
          <span>稀有度</span>
          <select className="input" value={d.rarity} onChange={(e) => set('rarity', e.target.value)}>
            {Object.entries(RARITY_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>

        {num('level', '等级')}
        {num('exp', '经验')}
        {num('atk', '攻击')}
        {num('def', '防御')}
        {num('hp', '血量')}
        {num('intel', '智力')}
        {num('energy', '当前精力')}
        {num('energyMax', '精力上限')}

        <label className="pet-edit-field">
          <span>心情</span>
          <select className="input" value={d.mood} onChange={(e) => set('mood', e.target.value)}>
            {Object.entries(MOOD_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="pet-edit-field">
          <span>状态</span>
          <select className="input" value={d.status} onChange={(e) => set('status', e.target.value)}>
            <option value="alive">正常</option>
            <option value="dead">死亡</option>
          </select>
        </label>

        <label className="pet-edit-field">
          <span>品种</span>
          <select
            className="input"
            value={d.speciesId}
            onChange={(e) => set('speciesId', e.target.value)}
          >
            <option value="">（无 · 元素字占位）</option>
            {(species ?? []).map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name}（{sp.rarity ? rarityLabel(sp.rarity) : '不限'}）
              </option>
            ))}
          </select>
        </label>

        {num('baseAtk', '成长基准·攻击')}
        {num('baseDef', '成长基准·防御')}
        {num('baseHp', '成长基准·血量')}
        {num('baseIntel', '成长基准·智力')}
      </div>

      <div className="pet-edit-checks">
        <label>
          <input
            type="checkbox"
            checked={d.shown}
            onChange={(e) => set('shown', e.target.checked)}
          />{' '}
          设为展示灵宠
        </label>
        <label>
          <input
            type="checkbox"
            checked={d.deified}
            onChange={(e) => set('deified', e.target.checked)}
          />{' '}
          已封神
        </label>
        <span className="t-caption faint">战力：{pet.power} → 保存后自动按新数值重算</span>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存这只灵宠的数值'}
        </button>
        {pet.status === 'dead' ? (
          <button type="button" className="btn btn--ghost" disabled={saving} onClick={() => void revivePet()}>
            复活这只灵宠
          </button>
        ) : null}
        <button type="button" className="btn btn--danger" disabled={saving} onClick={() => void releasePet()}>
          管理员放生
        </button>
      </div>
    </div>
  )
}
