import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, useConfirm } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type AssetGrantRecord, type PetItemView, type PetSpeciesAdmin, type PetSpeciesGrant, type PetSpeciesGrantUser, type PetView } from '../../lib/api'
import { PetConfigEditor } from './PetConfigEditor'
import { formatDateTime } from '../../lib/format'
import { rarityLabel, formLabel } from '../pets/shared'
import { PetEditForm } from './PetEditForm'

type AdminPet = PetView & { owner: { name: string; uid: string } }

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

export function PetsAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [configText, setConfigText] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [pets, setPets] = useState<AdminPet[] | null>(null)

  const [species, setSpecies] = useState<PetSpeciesAdmin[] | null>(null)
  const [spName, setSpName] = useState('')
  const [spDesc, setSpDesc] = useState('')
  const [spBusy, setSpBusy] = useState(false)
  const [spRarity, setSpRarity] = useState('')
  const [spGender, setSpGender] = useState('')
  const [spBaseLevel, setSpBaseLevel] = useState('1')
  const [spSort, setSpSort] = useState('0')
  const [spFile, setSpFile] = useState<File | null>(null)
  const [spFileKey, setSpFileKey] = useState(0)
  const [editingSpecies, setEditingSpecies] = useState<string | null>(null)
  const [spQuery, setSpQuery] = useState('')
  const [spRarityFilter, setSpRarityFilter] = useState('')
  const [spPage, setSpPage] = useState(0)
  const SP_PAGE_SIZE = 12
  const [items, setItems] = useState<PetItemView[] | null>(null)
  const [tab, setTab] = useState<'species' | 'config' | 'pets' | 'grant' | 'items' | 'addgrant'>('species')

  const PET_PAGE = 20
  const [petQueryInput, setPetQueryInput] = useState('')
  const [petQuery, setPetQuery] = useState('')
  const [petOffset, setPetOffset] = useState(0)
  const [petTotal, setPetTotal] = useState(0)
  const [expandedPet, setExpandedPet] = useState<string | null>(null)

  const [grants, setGrants] = useState<AssetGrantRecord[] | null>(null)
  const [grantTotals, setGrantTotals] = useState({ all: 0, verified: 0 })
  const [products, setProducts] = useState<
    Array<{ id: string; title: string; kind: string; active: boolean }>
  >([])
  const [grantAsset, setGrantAsset] = useState<'points' | 'member_points' | 'product'>('points')
  const [grantAmount, setGrantAmount] = useState('10')
  const [grantProductId, setGrantProductId] = useState('')
  const [grantScope, setGrantScope] = useState<'all' | 'verified'>('all')
  const [grantNote, setGrantNote] = useState('')
  const [grantBusy, setGrantBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api.adminPetConfig()
      setConfigText(JSON.stringify(res.config, null, 2))
      setLoading(false)
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载配置失败', 'error')
      setLoading(false)
    }
    try {
      const res = await api.adminPetSpecies()
      setSpecies(res.items)
    } catch {
      setSpecies([])
    }
    try {
      const res = await api.adminPetItems()
      setItems(res.items)
    } catch {
      setItems([])
    }
    try {
      const res = await api.adminGrants()
      setGrants(res.items)
      setGrantTotals({ all: res.userTotal, verified: res.verifiedTotal })
    } catch {
      setGrants([])
    }
    try {
      const res = await api.admin.products()
      setProducts(
        res.products.map((p) => ({ id: p.id, title: p.title, kind: p.kind, active: p.active })),
      )
    } catch {
      // 没有 content:publish 的发放管理员：退回站内商城（只有上架商品）
      try {
        const res = await api.store()
        setProducts(res.products.map((p) => ({ id: p.id, title: p.title, kind: p.kind, active: true })))
      } catch {
        setProducts([])
      }
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const loadPets = useCallback(async () => {
    try {
      const list = await api.adminPetList(petQuery, petOffset, PET_PAGE)
      setPets(list.items as AdminPet[])
      setPetTotal(list.total)
    } catch {
      setPets([])
      setPetTotal(0)
    }
  }, [petQuery, petOffset])

  useEffect(() => {
    void loadPets()
  }, [loadPets])

  const refreshAll = useCallback(() => {
    void load()
    void loadPets()
  }, [load, loadPets])
  usePageRefresh(refreshAll)

  const submitPetSearch = (e: FormEvent) => {
    e.preventDefault()
    const q = petQueryInput.trim()
    if (q === petQuery && petOffset === 0) {
      void loadPets()
      return
    }
    setPetQuery(q)
    setPetOffset(0)
  }

  const save = async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(configText)
    } catch {
      toast('不是合法的 JSON', 'error')
      return
    }
    setSaving(true)
    try {
      const res = await api.saveAdminPetConfig(parsed)
      setConfigText(JSON.stringify(res.config, null, 2))
      toast('已保存，立即生效')
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  const createSpecies = async () => {
    const name = spName.trim()
    if (!name) {
      toast('先写品种名', 'error')
      return
    }
    setSpBusy(true)
    try {
      const created = await api.saveAdminPetSpecies({
        name,
        description: spDesc.trim(),
        rarity: spRarity || null,
        gender: spGender || null,
        baseLevel: Math.max(1, Math.floor(Number(spBaseLevel) || 1)),
        sort: Number(spSort) || 0,
      })
      if (spFile) {
        const content = await readAsBase64(spFile)
        await api.uploadPetSpeciesImage(created.species.id, {
          mime: spFile.type,
          content,
          name: spFile.name,
        })
      }
      toast('品种已添加')
      setSpName('')
      setSpDesc('')
      setSpRarity('')
      setSpGender('')
      setSpBaseLevel('1')
      setSpSort('0')
      setSpFile(null)
      setSpFileKey((k) => k + 1)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加失败', 'error')
    } finally {
      setSpBusy(false)
    }
  }

  const doGrant = async () => {
    const amount = Number(grantAmount)
    if (!Number.isInteger(amount) || amount < 1) {
      toast('数量必须是正整数', 'error')
      return
    }
    if (grantAsset === 'product' && !grantProductId) {
      toast('先选一个商品', 'error')
      return
    }
    const n = grantScope === 'verified' ? grantTotals.verified : grantTotals.all
    const what =
      grantAsset === 'points'
        ? `普通积分 × ${amount}`
        : grantAsset === 'member_points'
          ? `会员积分 × ${amount}`
          : `商城商品「${
              products.find((p) => p.id === grantProductId)?.title ?? grantProductId
            }」 × ${amount}`
    const yes = await confirm({
      title: '确认全服发放？',
      message: `将给${
        grantScope === 'verified' ? '认证成员' : '全服所有人'
      }（${n} 人）每人发 ${what}。发放后立即到账，不可撤回。`,
      confirmText: '确认发放',
    })
    if (!yes) return
    setGrantBusy(true)
    try {
      const res = await api.adminGrant({
        asset: grantAsset,
        amount,
        scope: grantScope,
        productId: grantAsset === 'product' ? grantProductId : undefined,
        note: grantNote.trim(),
      })
      toast(`已发放给 ${res.recipients} 人`)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '发放失败', 'error')
    } finally {
      setGrantBusy(false)
    }
  }

  const changeSpeciesRarity = async (sp: PetSpeciesAdmin, rarity: string) => {
    setSpBusy(true)
    try {
      await api.saveAdminPetSpecies({
        id: sp.id,
        name: sp.name,
        description: sp.description,
        active: sp.active,
        sort: sp.sort,
        rarity: rarity || null,
      })
      toast('稀有度归属已更新')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setSpBusy(false)
    }
  }

  const toggleSpecies = async (sp: PetSpeciesAdmin) => {
    setSpBusy(true)
    try {
      await api.saveAdminPetSpecies({
        id: sp.id,
        name: sp.name,
        description: sp.description,
        active: !sp.active,
        sort: sp.sort,
      })
      toast(sp.active ? '已停用（以后不会再抽到）' : '已启用')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally {
      setSpBusy(false)
    }
  }

  const uploadSpeciesImage = async (sp: PetSpeciesAdmin, file: File | null) => {
    if (!file) return
    if (file.size > 1_000_000) {
      toast('图片超过 1MB，压一下再传', 'error')
      return
    }
    setSpBusy(true)
    try {
      const content = await readAsBase64(file)
      await api.uploadPetSpeciesImage(sp.id, { mime: file.type, content, name: file.name })
      toast('品种图片已更新')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '上传失败', 'error')
    } finally {
      setSpBusy(false)
    }
  }

  const removeSpeciesImage = async (sp: PetSpeciesAdmin) => {
    setSpBusy(true)
    try {
      await api.deletePetSpeciesImage(sp.id)
      toast('图片已删除')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    } finally {
      setSpBusy(false)
    }
  }

  const removeSpecies = async (sp: PetSpeciesAdmin) => {
    const yes = await confirm({
      title: `删除品种「${sp.name}」？`,
      message: '已经有灵宠是这个品种时不能删除（可以改成停用）。',
      confirmText: '删除',
    })
    if (!yes) return
    setSpBusy(true)
    try {
      await api.deletePetSpecies(sp.id)
      toast('已删除')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    } finally {
      setSpBusy(false)
    }
  }

  const spFiltered = (species ?? []).filter((sp) => {
    const q = spQuery.trim().toLowerCase()
    if (q && !`${sp.name} ${sp.description}`.toLowerCase().includes(q)) return false
    if (spRarityFilter === '__none__') return !sp.rarity
    if (spRarityFilter && sp.rarity !== spRarityFilter) return false
    return true
  })
  const spPageCount = Math.max(1, Math.ceil(spFiltered.length / SP_PAGE_SIZE))
  const spSafePage = Math.min(spPage, spPageCount - 1)
  const spPaged = spFiltered.slice(
    spSafePage * SP_PAGE_SIZE,
    (spSafePage + 1) * SP_PAGE_SIZE,
  )

  return (
    <>
      <NavBar title="灵宠管理" back />
      <div className="page__body">
        <p style={{ marginTop: 8 }}>
          <Link to="/admin/pet-title-preview" className="linklike">
            预览天榜称号铭牌 →
          </Link>
        </p>
        <div className="pet-admin-tabs" role="tablist" aria-label="灵宠管理">
          {(
            [
              ['species', '品种'],
              ['config', '数值配置'],
              ['pets', '全服灵宠'],
              ['grant', '全服发放'],
              ['items', '商店道具'],
              ['addgrant', '授权添加'],
            ] as Array<[typeof tab, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={`pet-admin-tab${tab === k ? ' pet-admin-tab--on' : ''}`}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'species' ? (
          <>
        <h2 className="section__title" style={{ marginTop: 8 }}>
          品种管理（{species?.length ?? 0}）
        </h2>
        <p className="t-caption faint" style={{ marginBottom: 10 }}>
          品种只决定「外观 + 默认名字」，不绑元素、不绑稀有度。抽到灵宠时会从启用中的品种里随机取一个。
          图片 ≤1MB，支持 JPG / PNG / WebP，建议 1:1 方图。停用的品种不会再被抽到，已拥有的不受影响。
          <strong>新增典藏：稀有度选「典藏」→ 填名字 / 简介 / 排序 → 选一张图片 → 新增</strong>。
          每个品种都能展开「编辑全部内容」。
        </p>

        <div className="card pet-species-form">
          <input
            className="input"
            placeholder="品种名（如：焰尾狐）"
            value={spName}
            maxLength={20}
            onChange={(e) => setSpName(e.target.value)}
          />
          <input
            className="input"
            placeholder="一句话简介（可选）"
            value={spDesc}
            maxLength={120}
            onChange={(e) => setSpDesc(e.target.value)}
          />
          <select
            className="input"
            value={spRarity}
            onChange={(e) => setSpRarity(e.target.value)}
            aria-label="稀有度归属"
          >
            <option value="">不限稀有度（任何级别都能抽到）</option>
            <option value="common">普通</option>
            <option value="rare">稀有</option>
            <option value="epic">史诗</option>
            <option value="legend">传说</option>
            <option value="collection">典藏</option>
          </select>
          <select
            className="input"
            value={spGender}
            onChange={(e) => setSpGender(e.target.value)}
            aria-label="性别"
          >
            <option value="">性别：抽取时随机</option>
            <option value="female">固定为雌</option>
            <option value="male">固定为雄</option>
            <option value="neutral">固定为中性</option>
          </select>
          <input
            className="input"
            type="number"
            min={1}
            max={1000}
            placeholder="初始等级（默认 1）"
            aria-label="初始等级"
            value={spBaseLevel}
            onChange={(e) => setSpBaseLevel(e.target.value)}
          />
          <input
            className="input"
            type="number"
            placeholder="排序（越小越靠前）"
            value={spSort}
            onChange={(e) => setSpSort(e.target.value)}
          />
          <label className="pet-species-file">
            <span>品种图片（可选，≤1MB，JPG / PNG / WebP）</span>
            <input
              key={spFileKey}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setSpFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <button type="button" className="btn btn--primary" disabled={spBusy} onClick={() => void createSpecies()}>
            新增品种并保存
          </button>
        </div>

        <div className="pet-species-tools">
          <input
            className="input"
            placeholder="搜品种名 / 简介"
            value={spQuery}
            onChange={(e) => {
              setSpQuery(e.target.value)
              setSpPage(0)
            }}
          />
          <select
            className="input"
            value={spRarityFilter}
            aria-label="按稀有度筛选"
            onChange={(e) => {
              setSpRarityFilter(e.target.value)
              setSpPage(0)
            }}
          >
            <option value="">全部稀有度</option>
            <option value="common">普通</option>
            <option value="rare">稀有</option>
            <option value="epic">史诗</option>
            <option value="legend">传说</option>
            <option value="collection">典藏</option>
            <option value="__none__">不限稀有度</option>
          </select>
          <span className="t-caption faint">共 {spFiltered.length} 个</span>
        </div>

        {species === null ? (
          <Spinner label="正在加载品种" />
        ) : spFiltered.length === 0 ? (
          <p className="t-caption faint" style={{ marginTop: 12 }}>
            没有符合条件的品种。
          </p>
        ) : (
          <>
            <div className="pet-species-list">
              {spPaged.map((sp) => (
              <div key={sp.id} className="pet-species-row">
                {sp.imageUrl ? (
                  <img className="pet-species-thumb pet-art" src={sp.imageUrl} alt="" loading="lazy" />
                ) : (
                  <span className="pet-species-thumb pet-species-thumb--empty">无图</span>
                )}
                <div className="grow">
                  {editingSpecies === sp.id ? (
                    <SpeciesEditForm
                      sp={sp}
                      onClose={() => setEditingSpecies(null)}
                      onSaved={() => {
                        setEditingSpecies(null)
                        void load()
                      }}
                    />
                  ) : (
                    <>
                  <div className="pet-rank__name">
                    {sp.name}
                    <span className="t-caption faint"> · {sp.rarity ? rarityLabel(sp.rarity) : '不限'}</span>
                    {!sp.active ? <span className="t-caption faint">（已停用）</span> : null}
                  </div>
                  <div className="t-caption faint">{sp.description || '没有简介'}</div>
                  <select
                    className="input pet-species-rarity"
                    value={sp.rarity ?? ''}
                    disabled={spBusy}
                    aria-label="稀有度归属"
                    onChange={(e) => void changeSpeciesRarity(sp, e.target.value)}
                  >
                    <option value="">不限</option>
                    <option value="common">普通</option>
                    <option value="rare">稀有</option>
                    <option value="epic">史诗</option>
                    <option value="legend">传说</option>
                    <option value="collection">典藏</option>
                  </select>
                  <div className="pet-species-actions">
                    <button
                      type="button"
                      className="linklike"
                      disabled={spBusy}
                      onClick={() => setEditingSpecies(sp.id)}
                    >
                      编辑全部内容
                    </button>
                    <label className="linklike">
                      上传图片
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null
                          void uploadSpeciesImage(sp, file)
                          e.target.value = ''
                        }}
                      />
                    </label>
                    {sp.hasImage ? (
                      <button
                        type="button"
                        className="linklike"
                        disabled={spBusy}
                        onClick={() => void removeSpeciesImage(sp)}
                      >
                        删图片
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="linklike"
                      disabled={spBusy}
                      onClick={() => void toggleSpecies(sp)}
                    >
                      {sp.active ? '停用' : '启用'}
                    </button>
                    <button
                      type="button"
                      className="linklike"
                      disabled={spBusy}
                      onClick={() => void removeSpecies(sp)}
                    >
                      删除
                    </button>
                  </div>
                    </>
                  )}
                </div>
              </div>
              ))}
            </div>
            <div className="pet-admin-pager">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={spSafePage === 0}
                onClick={() => setSpPage(spSafePage - 1)}
              >
                上一页
              </button>
              <span className="t-caption faint">
                第 {spSafePage + 1} / {spPageCount} 页
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={spSafePage >= spPageCount - 1}
                onClick={() => setSpPage(spSafePage + 1)}
              >
                下一页
              </button>
            </div>
          </>
        )}

          </>
        ) : null}

        {tab === 'grant' ? (
          <>
        <h2 className="section__title" style={{ marginTop: 26 }}>
          全服发放
        </h2>
        <p className="t-caption faint" style={{ marginBottom: 10 }}>
          给全服用户立即发放「普通积分 / 会员积分 / 商城商品」。会马上到账，并留下发放记录。
          当前可发：全服所有人 {grantTotals.all} 人、认证成员 {grantTotals.verified} 人。
        </p>
        <div className="card pet-grant">
          <div className="pet-grant__grid">
            <label className="pet-edit-field">
              <span>资产类型</span>
              <select
                className="input"
                value={grantAsset}
                onChange={(e) =>
                  setGrantAsset(e.target.value as 'points' | 'member_points' | 'product')
                }
              >
                <option value="points">普通积分</option>
                <option value="member_points">会员积分</option>
                <option value="product">商城商品（头像框 / 铭牌…）</option>
              </select>
            </label>
            <label className="pet-edit-field">
              <span>{grantAsset === 'product' ? '每人件数' : '每人数量'}</span>
              <input
                className="input"
                type="number"
                min={1}
                value={grantAmount}
                onChange={(e) => setGrantAmount(e.target.value)}
              />
            </label>
            <label className="pet-edit-field">
              <span>发放范围</span>
              <select
                className="input"
                value={grantScope}
                onChange={(e) => setGrantScope(e.target.value as 'all' | 'verified')}
              >
                <option value="all">全服所有人（{grantTotals.all}）</option>
                <option value="verified">仅认证成员（{grantTotals.verified}）</option>
              </select>
            </label>
            {grantAsset === 'product' ? (
              <label className="pet-edit-field">
                <span>选择商品</span>
                <select
                  className="input"
                  value={grantProductId}
                  onChange={(e) => setGrantProductId(e.target.value)}
                >
                  <option value="">— 请选择 —</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                      {p.active ? '' : '（已下架）'}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="pet-edit-field pet-grant__note">
              <span>备注（可选，仅记录用）</span>
              <input
                className="input"
                value={grantNote}
                maxLength={200}
                onChange={(e) => setGrantNote(e.target.value)}
              />
            </label>
          </div>
          <button
            type="button"
            className="btn btn--primary"
            disabled={grantBusy}
            onClick={() => void doGrant()}
          >
            {grantBusy ? '发放中…' : '全服发放'}
          </button>
        </div>

        {grants && grants.length > 0 ? (
          <>
            <h3 className="pet-grant__history-title">发放记录</h3>
            <div className="list pet-grant-history">
              {grants.slice(0, 10).map((g) => (
                <div key={g.id} className="pet-rank__row">
                  <span className="grow">
                    <span className="pet-rank__name">
                      {g.asset === 'points'
                        ? '普通积分'
                        : g.asset === 'member_points'
                          ? '会员积分'
                          : `商城商品 · ${g.productTitle ?? ''}`}{' '}
                      × {g.amount}
                    </span>
                    <span className="t-caption faint" style={{ display: 'block' }}>
                      {formatDateTime(g.createdAt)} ·{' '}
                      {g.scope === 'verified' ? '仅认证成员' : '全服'} · {g.recipients} 人
                      {g.note ? ` · ${g.note}` : ''}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : null}

          </>
        ) : null}

        {tab === 'config' ? (
          <>
            <h2 className="section__title" style={{ marginTop: 8 }}>
              数值配置
            </h2>
            <p className="t-caption faint" style={{ marginBottom: 10 }}>
              抽奖概率 / 抽奖积分 / 战力公式 / 签到奖励 / 等级 / 行动 / 精力 / 心情 / 对战 / 封神 / 新手任务…
              全部数值都可以在这里直接改。改完点保存立即生效。
            </p>
            <PetConfigEditor
              configText={configText}
              onChange={setConfigText}
              items={items}
              species={species}
              saving={saving}
              loading={loading}
              onSave={() => void save()}
            />
          </>
        ) : null}

        {tab === 'pets' ? (
          <>
        <h2 className="section__title" style={{ marginTop: 26 }}>
          全服灵宠（{petTotal}）
        </h2>
        <p className="t-caption faint" style={{ marginBottom: 8 }}>
          每只灵宠都能点「展开调整」直接改数值：等级、经验、攻击、防御、血量、智力、精力、心情、状态、
          稀有度、元素、性别、品种、成长基准、封神… 保存后战力按新数值自动重算。
          管理员还可以复活死亡灵宠，或「管理员放生」（从玩家小窝删除，不可恢复）。
        </p>
        <form className="pet-admin-search" onSubmit={submitPetSearch}>
          <input
            className="input"
            placeholder="搜灵宠名 / 主人名 / 主人 UID"
            value={petQueryInput}
            onChange={(e) => setPetQueryInput(e.target.value)}
          />
          <button type="submit" className="btn btn--ghost">
            搜索
          </button>
        </form>

        {pets && pets.length > 0 ? (
          <>
            <div className="list">
              {pets.map((p) => (
                <div key={p.id}>
                  <div className="pet-rank__row">
                    <span className="grow">
                      <span className="pet-rank__name">{p.name}</span>
                      <span className="t-caption faint" style={{ display: 'block' }}>
                        {rarityLabel(p.rarity)} · {formLabel(p.form)} · Lv.{p.level} · 战力 {p.power} ·{' '}
                        {p.owner.name}（{p.owner.uid}）· {p.status === 'dead' ? '死亡' : '正常'}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="linklike"
                      onClick={() => setExpandedPet(expandedPet === p.id ? null : p.id)}
                    >
                      {expandedPet === p.id ? '收起' : '展开调整'}
                    </button>
                  </div>
                  {expandedPet === p.id ? (
                    <PetEditForm
                      pet={p}
                      species={species}
                      onSaved={() => void loadPets()}
                    />
                  ) : null}
                </div>
              ))}
            </div>
            <div className="pet-admin-pager">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={petOffset === 0}
                onClick={() => setPetOffset(Math.max(0, petOffset - PET_PAGE))}
              >
                上一页
              </button>
              <span className="t-caption faint">
                第 {Math.floor(petOffset / PET_PAGE) + 1} / {Math.max(1, Math.ceil(petTotal / PET_PAGE))} 页
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={petOffset + PET_PAGE >= petTotal}
                onClick={() => setPetOffset(petOffset + PET_PAGE)}
              >
                下一页
              </button>
            </div>
          </>
        ) : (
          <p className="t-caption faint">还没有灵宠。</p>
        )}
          </>
        ) : null}

        {tab === 'items' ? <PetItemAdmin items={items} onChanged={() => void load()} /> : null}
        {tab === 'addgrant' ? <PetSpeciesGrantAdmin /> : null}
      </div>
    </>
  )
}


function SpeciesEditForm({
  sp,
  onClose,
  onSaved,
}: {
  sp: PetSpeciesAdmin
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useApp()
  const [name, setName] = useState(sp.name)
  const [description, setDescription] = useState(sp.description)
  const [rarity, setRarity] = useState(sp.rarity ?? '')
  const [gender, setGender] = useState(sp.gender ?? '')
  const [baseLevel, setBaseLevel] = useState(String(sp.baseLevel ?? 1))
  const [sort, setSort] = useState(String(sp.sort))
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const n = name.trim()
    if (!n) {
      toast('品种名不能为空', 'error')
      return
    }
    setSaving(true)
    try {
      await api.saveAdminPetSpecies({
        id: sp.id,
        name: n,
        description: description.trim(),
        rarity: rarity || null,
        gender: gender || null,
        baseLevel: Math.max(1, Math.floor(Number(baseLevel) || 1)),
        sort: Number(sort) || 0,
        active: sp.active,
      })
      toast('品种内容已保存')
      onSaved()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="pet-species-editbox">
      <label className="pet-edit-field">
        <span>品种名</span>
        <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="pet-edit-field">
        <span>简介</span>
        <textarea
          className="input"
          rows={2}
          maxLength={120}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className="pet-edit-field">
        <span>稀有度</span>
        <select className="input" value={rarity} onChange={(e) => setRarity(e.target.value)}>
          <option value="">不限</option>
          <option value="common">普通</option>
          <option value="rare">稀有</option>
          <option value="epic">史诗</option>
          <option value="legend">传说</option>
          <option value="collection">典藏</option>
        </select>
      </label>
      <label className="pet-edit-field">
        <span>性别（设置后抽取时固定此性别）</span>
        <select className="input" value={gender} onChange={(e) => setGender(e.target.value)}>
          <option value="">随机（抽取时随机雌/雄/中性）</option>
          <option value="female">雌</option>
          <option value="male">雄</option>
          <option value="neutral">中性</option>
        </select>
      </label>
      <label className="pet-edit-field">
        <span>初始等级（抽出时的等级）</span>
        <input
          className="input"
          type="number"
          min={1}
          max={1000}
          value={baseLevel}
          onChange={(e) => setBaseLevel(e.target.value)}
        />
      </label>
      <label className="pet-edit-field">
        <span>排序（越小越靠前）</span>
        <input className="input" type="number" value={sort} onChange={(e) => setSort(e.target.value)} />
      </label>
      <div className="pet-species-editbox__actions">
        <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存'}
        </button>
        <button type="button" className="btn btn--ghost" disabled={saving} onClick={onClose}>
          取消
        </button>
      </div>
    </div>
  )
}

interface ItemDraft {
  name: string
  description: string
  kind: string
  value: string
  price: string
  sort: string
  active: boolean
  limitEnabled: boolean
  limitCount: string
}

const blankItemDraft = (): ItemDraft => ({
  name: '',
  description: '',
  kind: 'exp_pill',
  value: '100',
  price: '100',
  sort: '0',
  active: true,
  limitEnabled: false,
  limitCount: '1',
})

function PetItemAdmin({
  items,
  onChanged,
}: {
  items: PetItemView[] | null
  onChanged: () => void
}) {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [form, setForm] = useState<ItemDraft>(blankItemDraft)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const setField = <K extends keyof ItemDraft>(k: K, v: ItemDraft[K]) =>
    setForm((f) => ({ ...f, [k]: v }))

  const reset = () => {
    setEditingId(null)
    setForm(blankItemDraft())
  }

  const edit = (it: PetItemView) => {
    setEditingId(it.id)
    setForm({
      name: it.name,
      description: it.description,
      kind: it.kind,
      value: String(it.value),
      price: String(it.price),
      sort: String(it.sort),
      active: it.active,
      limitEnabled: it.limitEnabled ?? false,
      limitCount: String(it.limitCount ?? 1),
    })
  }

  const save = async () => {
    const name = form.name.trim()
    if (!name) {
      toast('道具名不能为空', 'error')
      return
    }
    setBusy(true)
    try {
      await api.saveAdminPetItem({
        ...(editingId ? { id: editingId } : {}),
        name,
        description: form.description.trim(),
        kind: form.kind,
        value: Number(form.value) || 0,
        price: Number(form.price) || 0,
        sort: Number(form.sort) || 0,
        active: form.active,
        limitEnabled: form.limitEnabled,
        limitCount: Math.max(0, Math.floor(Number(form.limitCount) || 0)),
      })
      toast(editingId ? '道具已保存' : '道具已添加')
      reset()
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (it: PetItemView) => {
    const yes = await confirm({
      title: `删除道具「${it.name}」？`,
      message: '有玩家仓库里还有这个道具时不能删除（可以改成下架）。',
      confirmText: '删除',
    })
    if (!yes) return
    setBusy(true)
    try {
      await api.deleteAdminPetItem(it.id)
      toast('道具已删除')
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h2 className="section__title" style={{ marginTop: 8 }}>
        商店道具（{items?.length ?? 0}）
      </h2>
      <p className="t-caption faint" style={{ marginBottom: 10 }}>
        灵宠商店里用积分兑换的道具。名字、说明、效果类型、效果数值、价格、排序、是否上架都能改。
        经验丹：使用后给灵宠加经验；复活卡：复活一只死亡的灵宠。
      </p>

      <div className="card pet-item-form">
        <p className="t-title3" style={{ marginBottom: 4 }}>
          {editingId ? `编辑道具：${form.name || editingId}` : '新增道具'}
        </p>
        <div className="pet-edit-grid">
          <label className="pet-edit-field">
            <span>道具名</span>
            <input
              className="input"
              value={form.name}
              maxLength={20}
              onChange={(e) => setField('name', e.target.value)}
            />
          </label>
          <label className="pet-edit-field">
            <span>效果类型</span>
            <select className="input" value={form.kind} onChange={(e) => setField('kind', e.target.value)}>
              <option value="exp_pill">经验丹（使用 → 加经验）</option>
              <option value="revive">复活卡（复活死亡灵宠）</option>
              <option value="energy_pill_low">低阶精力丹（按 value% 恢复精力）</option>
              <option value="energy_pill_high">高阶精力丹（回满精力 + 概率增益）</option>
              <option value="cleanse">清心涤尘丹（清除负面效果）</option>
            </select>
          </label>
          <label className="pet-edit-field">
            <span>效果数值（经验丹 = 加多少经验）</span>
            <input
              className="input"
              type="number"
              value={form.value}
              onChange={(e) => setField('value', e.target.value)}
            />
          </label>
          <label className="pet-edit-field">
            <span>价格（积分）</span>
            <input
              className="input"
              type="number"
              value={form.price}
              onChange={(e) => setField('price', e.target.value)}
            />
          </label>
          <label className="pet-edit-field">
            <span>排序（越小越靠前）</span>
            <input
              className="input"
              type="number"
              value={form.sort}
              onChange={(e) => setField('sort', e.target.value)}
            />
          </label>
          <label className="pet-edit-field">
            <span>说明</span>
            <input
              className="input"
              value={form.description}
              maxLength={200}
              onChange={(e) => setField('description', e.target.value)}
            />
          </label>
          <label className="pet-edit-checks" style={{ alignSelf: 'end' }}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setField('active', e.target.checked)}
            />{' '}
            上架中
          </label>
          <label className="pet-edit-checks" style={{ alignSelf: 'end' }}>
            <input
              type="checkbox"
              checked={form.limitEnabled}
              onChange={(e) => setField('limitEnabled', e.target.checked)}
            />{' '}
            开启限购（每人累计）
          </label>
          <label className="pet-edit-field">
            <span>限购数量（每人最多买几个）</span>
            <input
              className="input"
              type="number"
              min={1}
              disabled={!form.limitEnabled}
              value={form.limitCount}
              onChange={(e) => setField('limitCount', e.target.value)}
            />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void save()}>
            {busy ? '保存中…' : editingId ? '保存修改' : '新增道具'}
          </button>
          {editingId ? (
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={reset}>
              取消编辑
            </button>
          ) : null}
        </div>
      </div>

      {items === null ? (
        <Spinner label="正在加载道具" />
      ) : items.length === 0 ? (
        <p className="t-caption faint" style={{ marginTop: 12 }}>
          还没有道具。
        </p>
      ) : (
        <div className="pet-shop-list" style={{ marginTop: 12 }}>
          {items.map((it) => (
            <div key={it.id} className="pet-shop-item">
              <span className="pet-shop-item__glyph" aria-hidden="true">
                {it.kind === 'exp_pill' ? '丹' : it.kind === 'revive' ? '复' : it.kind === 'energy_pill_low' ? '气' : it.kind === 'energy_pill_high' ? '灵' : it.kind === 'cleanse' ? '净' : '物'}
              </span>
              <span className="grow">
                <span className="pet-shop-item__name">
                  {it.name}
                  {!it.active ? <span className="t-caption faint">（已下架）</span> : null}
                </span>
                <span className="t-caption faint" style={{ display: 'block' }}>
                  {it.description || '没有说明'}
                </span>
                <span className="t-caption faint" style={{ display: 'block' }}>
                  {it.kind === 'exp_pill' ? `使用 +${it.value} 经验` : it.kind === 'revive' ? '复活死亡灵宠' : it.kind === 'energy_pill_low' ? `恢复 ${it.value}% 精力` : it.kind === 'energy_pill_high' ? '回满精力 + 概率「灵光护体」' : it.kind === 'cleanse' ? '清除一切负面效果（不能复活）' : it.kind}
                  {' · '}价格 {it.price} 积分 · 排序 {it.sort}
                  {it.limitEnabled ? ` · 每人限购 ${it.limitCount} 个` : ''}
                </span>
              </span>
              <span className="pet-shop-item__buy">
                <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => edit(it)}>
                  编辑
                </button>
                <button type="button" className="linklike" disabled={busy} onClick={() => void remove(it)}>
                  删除
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}


function PetSpeciesGrantAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [grants, setGrants] = useState<PetSpeciesGrant[] | null>(null)
  const [users, setUsers] = useState<PetSpeciesGrantUser[] | null>(null)
  const [userQ, setUserQ] = useState('')
  const [userId, setUserId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const loadGrants = useCallback(async () => {
    try {
      const res = await api.adminPetSpeciesGrants()
      setGrants(res.grants)
    } catch (err) {
      setGrants([])
      toast(err instanceof Error ? err.message : '加载授权失败', 'error')
    }
  }, [toast])

  useEffect(() => {
    void loadGrants()
  }, [loadGrants])

  useEffect(() => {
    api
      .adminPetSpeciesGrantUsers()
      .then((res) => setUsers(res.users))
      .catch(() => setUsers([]))
  }, [])

  const q = userQ.trim().toLowerCase()
  const filteredUsers = (users ?? []).filter(
    (u) => !q || u.name.toLowerCase().includes(q) || u.uid.includes(q),
  )

  const grant = async () => {
    if (!userId) {
      toast('请选择要授权的账号', 'error')
      return
    }
    setBusy(true)
    try {
      await api.createPetSpeciesGrant({ userId, note: note.trim() })
      toast('已授予「添加灵宠品种」权限')
      setUserId('')
      setUserQ('')
      setNote('')
      await loadGrants()
    } catch (err) {
      toast(err instanceof Error ? err.message : '授权失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (g: PetSpeciesGrant) => {
    const ok = await confirm({
      title: `撤销「${g.userName}」的添加灵宠品种权限？`,
      message: '撤销后对方不能再提交新的灵宠品种。已提交的品种和玩家已经抽到的灵宠不受影响。',
      confirmText: '撤销权限',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.revokePetSpeciesGrant(g.id)
      toast('已撤销授权')
      await loadGrants()
    } catch (err) {
      toast(err instanceof Error ? err.message : '撤销失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h2 className="section__title" style={{ marginTop: 8 }}>
        给其他账号授权添加灵宠
      </h2>
      <p className="t-caption faint" style={{ marginBottom: 10 }}>
        管理员只授予权限；被授权人自己上传图片、填写名称 / 稀有度 / 性别 / 初始等级，
        制作成一个新的「图鉴品种」，提交后立刻进入全服抽卡池和灵宠图鉴池。
      </p>

      <div className="card pet-item-form">
        <div className="pet-edit-grid">
          <label className="pet-edit-field">
            <span>搜索账号（名字 / UID）</span>
            <input
              className="input"
              value={userQ}
              placeholder="例如：小鹿 / 20001"
              onChange={(e) => setUserQ(e.target.value)}
            />
          </label>
          <label className="pet-edit-field">
            <span>要授权的账号</span>
            <select
              className="input"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              disabled={!users}
            >
              <option value="">{users ? '请选择账号' : '账号加载中…'}</option>
              {filteredUsers.slice(0, 100).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}（{u.uid}）{u.verified ? ' · 认证' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="pet-edit-field">
            <span>授权备注（可选）</span>
            <input
              className="input"
              value={note}
              maxLength={60}
              placeholder="例如：活动投稿作者"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>

        <div style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => void grant()}
          >
            {busy ? '授权中…' : '授予添加灵宠品种权限'}
          </button>
        </div>
      </div>

      <h3 className="section__title" style={{ marginTop: 18 }}>
        有效的授权（{grants?.length ?? 0}）
      </h3>
      {grants === null ? (
        <Spinner label="正在加载授权" />
      ) : grants.length === 0 ? (
        <p className="t-caption faint">还没有给任何账号授权。</p>
      ) : (
        <div className="list">
          {grants.map((g) => (
            <div key={g.id} className="list__row list__row--plain">
              <span className="grow">
                <span className="list__title" style={{ display: 'block' }}>
                  {g.userName}
                  <span className="t-caption faint"> {g.userUid}</span>
                  {g.note ? ` · ${g.note}` : ''}
                </span>
                <span className="list__sub">{formatDateTime(g.createdAt)}</span>
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => void revoke(g)}
              >
                撤销
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
