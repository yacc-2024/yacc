import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../state/AppContext'
import { NavBar, EmptyState } from '../../components/ui'
import { Spinner, usePageRefresh } from '../../components/PullToRefresh'
import { api, type PetSpeciesSubmitInfo } from '../../lib/api'
import { RARITY_LABEL, RARITY_ORDER, rarityLabel } from './shared'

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

export function PetGrantAdd() {
  const { account, mode, toast } = useApp()
  const [info, setInfo] = useState<PetSpeciesSubmitInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rarity, setRarity] = useState('common')
  const [gender, setGender] = useState('')
  const [baseLevel, setBaseLevel] = useState('1')
  const [file, setFile] = useState<File | null>(null)
  const [fileKey, setFileKey] = useState(0)

  const load = useCallback(async () => {
    if (mode !== 'online' || !account) return
    try {
      setInfo(await api.petsSpeciesSubmitInfo())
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
        <NavBar title="添加灵宠品种" back />
        <EmptyState icon="heart" title="离线模式不能提交" desc="连上服务器后再来。" />
      </>
    )
  }
  if (!account) {
    return (
      <>
        <NavBar title="添加灵宠品种" back />
        <div className="page__body">
          <EmptyState icon="heart" title="先登录" desc="登录后才能查看授权。" />
        </div>
      </>
    )
  }
  if (!info) {
    return (
      <>
        <NavBar title="添加灵宠品种" back />
        <div className="page__body">
          {error ? <EmptyState icon="heart" title="加载失败" desc={error} /> : <Spinner label="正在加载授权" />}
        </div>
      </>
    )
  }

  const submit = async () => {
    const n = name.trim()
    if (!n) {
      toast('请给新品种起个名字', 'error')
      return
    }
    if (!file) {
      toast('请上传灵宠图片', 'error')
      return
    }
    const lv = Math.floor(Number(baseLevel) || 0)
    if (lv < 1 || lv > 1000) {
      toast('初始等级要是 1~1000 的整数', 'error')
      return
    }
    setBusy(true)
    try {
      const content = await readAsBase64(file)
      const res = await api.petsSpeciesSubmit({
        name: n,
        description: description.trim(),
        rarity,
        gender,
        baseLevel: lv,
        image: { mime: file.type, content, name: file.name },
      })
      toast(`新品种「${res.species.name}」已加入抽卡池和图鉴`)
      setName('')
      setDescription('')
      setGender('')
      setBaseLevel('1')
      setFile(null)
      setFileKey((k) => k + 1)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '提交失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <NavBar title="添加灵宠品种" back />
      <div className="page__body pets-page">
        <p className="t-caption faint" style={{ marginBottom: 10 }}>
          管理员已授予你「添加灵宠品种」的权限。上传图片并填写资料，就能制作一个新的图鉴品种，
          它会直接进入全服抽卡池和灵宠图鉴。
        </p>

        {!info.canSubmit ? (
          <div className="card pet-welcome">
            <p className="pet-welcome__title">还没有提交权限</p>
            <p className="t-caption faint">等管理员给你授予权限后再来吧。</p>
          </div>
        ) : (
          <div className="card pet-item-form">
            <p className="t-title3" style={{ marginBottom: 4 }}>
              制作一个新品种
            </p>

            <div className="pet-edit-grid">
              <label className="pet-edit-field">
                <span>灵宠图片（≤1MB，JPG / PNG / WebP）</span>
                <input
                  key={fileKey}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="pet-edit-field">
                <span>品种名</span>
                <input
                  className="input"
                  value={name}
                  maxLength={20}
                  placeholder="例如：云霓灵鹿"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="pet-edit-field">
                <span>稀有度（进入哪个品质池）</span>
                <select className="input" value={rarity} onChange={(e) => setRarity(e.target.value)}>
                  {RARITY_ORDER.map((r) => (
                    <option key={r} value={r}>
                      {RARITY_LABEL[r]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="pet-edit-field">
                <span>性别</span>
                <select className="input" value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="">随机（抽到时随机雌/雄/中性）</option>
                  <option value="female">雌</option>
                  <option value="male">雄</option>
                  <option value="neutral">中性</option>
                </select>
              </label>
              <label className="pet-edit-field">
                <span>初始等级（抽出时的等级，1~1000）</span>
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
                <span>简介（可选）</span>
                <input
                  className="input"
                  value={description}
                  maxLength={120}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
            </div>

            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? '提交中…' : '提交新品种'}
              </button>
              <span className="t-caption faint" style={{ marginLeft: 8 }}>
                提交后立刻进入抽卡池 + 图鉴池
              </span>
            </div>
          </div>
        )}

        <h2 className="section__title" style={{ marginTop: 18 }}>
          我提交过的品种（{info.submissions.length}）
        </h2>
        {info.submissions.length === 0 ? (
          <p className="t-caption faint">还没有提交过品种。</p>
        ) : (
          <div className="pet-grant-grid">
            {info.submissions.map((sp) => (
              <div key={sp.id} className="pet-grant-card">
                {sp.imageUrl ? (
                  <img className="pet-grant-card__art" src={sp.imageUrl} alt="" loading="lazy" />
                ) : (
                  <span className="pet-grant-card__art pet-grant-card__art--empty">
                    {sp.name.slice(0, 1)}
                  </span>
                )}
                <span className="pet-grant-card__name">{sp.name}</span>
                <span className="t-caption faint">
                  {rarityLabel(sp.rarity ?? '')} · 初始 Lv.{sp.baseLevel}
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
