import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../state/AppContext'
import { NavBar, Sheet, useConfirm } from '../../components/ui'
import { Field } from '../../components/form'
import { api, type AdminVoteEvent, type ShelfNovel, type VoteRulesView } from '../../lib/api'

const DEFAULT_RULES: VoteRulesView = {
  eligibility: 'verified',
  login: { enabled: true, amount: 1 },
  post: { enabled: true, amount: 1, dailyLimit: 1 },
  comment: { enabled: true, amount: 1, dailyLimit: 1 },
  fixed: { enabled: true, mode: 'once', interval: 'day' },
  allowSelfVote: false,
  allowChangeVote: false,
  maxTickets: 0,
}

type OptionDraft = { targetType: string; targetId: string; label: string }
type FormState = {
  id: string
  scope: 'bookshelf' | 'site'
  title: string
  ticketName: string
  description: string
  startAt: string
  endAt: string
  status: string
  rules: VoteRulesView
  options: OptionDraft[]
}

function toInput(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function fromInput(value: string): string {
  return new Date(value).toISOString()
}

function emptyForm(): FormState {
  const now = Date.now()
  return {
    id: '',
    scope: 'bookshelf',
    title: '',
    ticketName: '最佳作品票',
    description: '',
    startAt: new Date(now).toISOString(),
    endAt: new Date(now + 7 * 86400_000).toISOString(),
    status: 'draft',
    rules: structuredClone(DEFAULT_RULES),
    options: [],
  }
}

export function VotesAdmin() {
  const { toast } = useApp()
  const confirm = useConfirm()
  const [events, setEvents] = useState<AdminVoteEvent[]>([])
  const [novels, setNovels] = useState<ShelfNovel[]>([])
  const [form, setForm] = useState<FormState | null>(null)
  const [grant, setGrant] = useState<AdminVoteEvent | null>(null)
  const [grantAmount, setGrantAmount] = useState('1')
  const [grantNote, setGrantNote] = useState('')
  const [adjust, setAdjust] = useState<AdminVoteEvent | null>(null)
  const [adjustOption, setAdjustOption] = useState('')
  const [adjustDelta, setAdjustDelta] = useState('1')
  const [adjustReason, setAdjustReason] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api.adminVoteEvents()
      setEvents(res.events)
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载失败', 'error')
    }
  }, [toast])

  useEffect(() => {
    void load()
    void api
      .shelfNovels({ limit: 100 })
      .then((res) => setNovels(res.novels))
      .catch(() => setNovels([]))
  }, [load])

  const openEdit = (event: AdminVoteEvent) => {
    setForm({
      id: event.id,
      scope: event.scope,
      title: event.title,
      ticketName: event.ticketName,
      description: event.description,
      startAt: event.startAt,
      endAt: event.endAt,
      status: event.status,
      rules: structuredClone(event.rules),
      options: event.options.map((o) => ({
        targetType: o.target_type,
        targetId: o.target_id,
        label: o.label,
      })),
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const setRule = <K extends keyof VoteRulesView>(key: K, value: VoteRulesView[K]) => {
    setForm((prev) => (prev ? { ...prev, rules: { ...prev.rules, [key]: value } } : prev))
  }

  const serialize = (f: FormState) => ({
    scope: f.scope,
    title: f.title.trim(),
    ticketName: f.ticketName.trim(),
    description: f.description.slice(0, 2000),
    startAt: f.startAt,
    endAt: f.endAt,
    status: f.status,
    rules: f.rules,
    options: f.options
      .filter((o) => o.targetId.trim())
      .map((o) => ({
        targetType: f.scope === 'bookshelf' ? 'novel' : o.targetType,
        targetId: o.targetId.trim(),
        label: o.label.trim(),
      })),
  })

  const save = async () => {
    if (!form) return
    try {
      const payload = serialize(form)
      if (form.id) {
        const existing = events.find((e) => e.id === form.id)
        if (existing && existing.status !== 'draft') delete (payload as { options?: unknown }).options
        await api.saveVoteEvent(form.id, payload)
        toast('已保存')
      } else {
        await api.createVoteEvent(payload)
        toast('投票活动已创建')
      }
      setForm(null)
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    }
  }

  const setStatus = async (event: AdminVoteEvent, status: string) => {
    try {
      await api.saveVoteEvent(event.id, { status })
      toast(status === 'active' ? '投票已开始' : status === 'ended' ? '投票已结束' : '状态已更新')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  const publish = async (event: AdminVoteEvent) => {
    const yes = await confirm({
      title: '发布排行榜？',
      message: '发布后成员将能看到最终排名，结果会成为固定快照。',
      confirmText: '确认发布',
    })
    if (!yes) return
    try {
      await api.publishVote(event.id)
      toast('排行榜已发布')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '发布失败', 'error')
    }
  }

  const submitGrant = async () => {
    if (!grant) return
    try {
      await api.grantVoteTickets(grant.id, {
        amount: Math.max(1, Number(grantAmount) || 1),
        note: grantNote,
      })
      toast('已发放给符合条件的成员')
      setGrant(null)
      setGrantNote('')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '发放失败', 'error')
    }
  }

  const submitAdjust = async () => {
    if (!adjust) return
    try {
      await api.adjustVote(adjust.id, {
        optionId: adjustOption,
        delta: Number(adjustDelta) || 0,
        reason: adjustReason,
      })
      toast('已记录调整')
      setAdjust(null)
      setAdjustReason('')
      await load()
    } catch (err) {
      toast(err instanceof Error ? err.message : '调整失败', 'error')
    }
  }

  const setOption = (index: number, patch: Partial<OptionDraft>) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            options: prev.options.map((o, i) => (i === index ? { ...o, ...patch } : o)),
          }
        : prev,
    )
  }

  const addOption = () => {
    setForm((prev) => {
      if (!prev) return prev
      if (prev.scope === 'bookshelf') {
        const novel = novels.find((n) => !prev.options.some((o) => o.targetId === n.id))
        return {
          ...prev,
          options: [
            ...prev.options,
            {
              targetType: 'novel',
              targetId: novel?.id ?? '',
              label: novel?.title ?? '',
            },
          ],
        }
      }
      return {
        ...prev,
        options: [...prev.options, { targetType: 'custom', targetId: '', label: '' }],
      }
    })
  }

  return (
    <>
      <NavBar
        title="投票管理"
        back
        action={
          <button
            type="button"
            className="nav__action"
            aria-label="新建投票活动"
            onClick={() => setForm(emptyForm())}
          >
            ＋
          </button>
        }
      />
      <div className="page__body">
        <p className="t-caption faint" style={{ marginBottom: 12, lineHeight: 1.6 }}>
          书架「x票」和站内投票活动共用一套票务规则。没有创建活动时，前台不会显示投票入口。
        </p>

        <div className={form ? 'vote-admin-layout' : ''}>
        {form ? (
          <div className="card" style={{ padding: 16, marginBottom: 16 }}>
            <div className="section__head">
              <h2 className="section__title">{form.id ? '编辑投票' : '新建投票'}</h2>
              <button type="button" className="linklike" onClick={() => setForm(null)}>
                收起
              </button>
            </div>
            <Field label="活动范围">
              <div className="chips">
                {[
                  { value: 'bookshelf' as const, label: '书架 x票' },
                  { value: 'site' as const, label: '站内投票活动' },
                ].map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className="chip"
                    aria-pressed={form.scope === s.value}
                    disabled={!!form.id}
                    onClick={() =>
                      setForm({
                        ...form,
                        scope: s.value,
                        options: [],
                      })
                    }
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="活动名称">
              <input
                className="input"
                value={form.title}
                placeholder="例如：本月最佳作品"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </Field>
            <Field label="票名" hint="显示给成员，例如「最佳作品票」">
              <input
                className="input"
                value={form.ticketName}
                onChange={(e) => setForm({ ...form, ticketName: e.target.value })}
              />
            </Field>
            <Field label="活动说明">
              <textarea
                className="textarea"
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <div className="row gap-2" style={{ alignItems: 'flex-start' }}>
              <div className="grow">
                <Field label="开始时间">
                  <input
                    className="input"
                    type="datetime-local"
                    value={toInput(form.startAt)}
                    onChange={(e) => setForm({ ...form, startAt: fromInput(e.target.value) })}
                  />
                </Field>
              </div>
              <div className="grow">
                <Field label="截止时间">
                  <input
                    className="input"
                    type="datetime-local"
                    value={toInput(form.endAt)}
                    onChange={(e) => setForm({ ...form, endAt: fromInput(e.target.value) })}
                  />
                </Field>
              </div>
            </div>

            <p className="form-section">获得票的方式</p>
            <Field label="参与资格">
              <select
                className="input"
                value={form.rules.eligibility}
                onChange={(e) =>
                  setRule('eligibility', e.target.value === 'all' ? 'all' : 'verified')
                }
              >
                <option value="verified">仅认证成员</option>
                <option value="all">所有成员</option>
              </select>
            </Field>
            <div className="field">
              <label className="field__label">获得方式</label>
              <div className="vote-admin-rules">
                <label>
                  <input
                    type="checkbox"
                    checked={form.rules.login.enabled}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          login: { ...form.rules.login, enabled: e.target.checked },
                        },
                      })
                    }
                  />
                  登录每天
                  <input
                    className="input vote-admin-number"
                    type="number"
                    min={1}
                    max={100}
                    value={form.rules.login.amount}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          login: { ...form.rules.login, amount: Number(e.target.value) || 1 },
                        },
                      })
                    }
                  />
                  张
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={form.rules.post.enabled}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          post: { ...form.rules.post, enabled: e.target.checked },
                        },
                      })
                    }
                  />
                  发帖
                  <input
                    className="input vote-admin-number"
                    type="number"
                    min={1}
                    max={100}
                    value={form.rules.post.amount}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          post: { ...form.rules.post, amount: Number(e.target.value) || 1 },
                        },
                      })
                    }
                  />
                  张，每天上限
                  <input
                    className="input vote-admin-number"
                    type="number"
                    min={0}
                    max={100}
                    value={form.rules.post.dailyLimit}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          post: { ...form.rules.post, dailyLimit: Number(e.target.value) || 0 },
                        },
                      })
                    }
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={form.rules.comment.enabled}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          comment: { ...form.rules.comment, enabled: e.target.checked },
                        },
                      })
                    }
                  />
                  评论
                  <input
                    className="input vote-admin-number"
                    type="number"
                    min={1}
                    max={100}
                    value={form.rules.comment.amount}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          comment: { ...form.rules.comment, amount: Number(e.target.value) || 1 },
                        },
                      })
                    }
                  />
                  张，每天上限
                  <input
                    className="input vote-admin-number"
                    type="number"
                    min={0}
                    max={100}
                    value={form.rules.comment.dailyLimit}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          comment: {
                            ...form.rules.comment,
                            dailyLimit: Number(e.target.value) || 0,
                          },
                        },
                      })
                    }
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={form.rules.fixed.enabled}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          fixed: { ...form.rules.fixed, enabled: e.target.checked },
                        },
                      })
                    }
                  />
                  管理员固定发放
                  <select
                    className="input vote-admin-number"
                    value={form.rules.fixed.mode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rules: {
                          ...form.rules,
                          fixed: {
                            ...form.rules.fixed,
                            mode: e.target.value === 'periodic' ? 'periodic' : 'once',
                          },
                        },
                      })
                    }
                  >
                    <option value="once">一次性</option>
                    <option value="periodic">周期发放</option>
                  </select>
                  {form.rules.fixed.mode === 'periodic' ? (
                    <select
                      className="input vote-admin-number"
                      value={form.rules.fixed.interval}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          rules: {
                            ...form.rules,
                            fixed: {
                              ...form.rules.fixed,
                              interval:
                                e.target.value === 'week' || e.target.value === 'month'
                                  ? e.target.value
                                  : 'day',
                            },
                          },
                        })
                      }
                    >
                      <option value="day">每天</option>
                      <option value="week">每周</option>
                      <option value="month">每月</option>
                    </select>
                  ) : null}
                </label>
              </div>
            </div>
            <div className="field">
              <label className="field__label">其他规则</label>
              <div className="vote-admin-rules">
                <label>
                  <input
                    type="checkbox"
                    checked={form.rules.allowSelfVote}
                    onChange={(e) => setRule('allowSelfVote', e.target.checked)}
                  />
                  允许作者给自己投票
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={form.rules.allowChangeVote}
                    onChange={(e) => setRule('allowChangeVote', e.target.checked)}
                  />
                  允许改投（默认不可撤回）
                </label>
                <label>
                  每人最多投
                  <input
                    className="input vote-admin-number"
                    type="number"
                    min={0}
                    value={form.rules.maxTickets}
                    onChange={(e) => setRule('maxTickets', Number(e.target.value) || 0)}
                  />
                  张（0 表示不限）
                </label>
              </div>
            </div>

            <p className="form-section">
              候选对象
              {form.status !== 'draft' && form.id ? '（活动开始后不可替换）' : ''}
            </p>
            {form.options.map((option, index) => (
              <div key={index} className="vote-admin-option">
                {form.scope === 'bookshelf' ? (
                  <select
                    className="input grow"
                    value={option.targetId}
                    disabled={form.status !== 'draft' && !!form.id}
                    onChange={(e) => {
                      const novel = novels.find((n) => n.id === e.target.value)
                      setOption(index, {
                        targetId: e.target.value,
                        label: novel?.title ?? '',
                        targetType: 'novel',
                      })
                    }}
                  >
                    <option value="">选择书架作品</option>
                    {novels.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                    {!novels.some((n) => n.id === option.targetId) && option.targetId ? (
                      <option value={option.targetId}>{option.label || option.targetId}</option>
                    ) : null}
                  </select>
                ) : (
                  <>
                    <select
                      className="input"
                      value={option.targetType}
                      disabled={form.status !== 'draft' && !!form.id}
                      onChange={(e) => setOption(index, { targetType: e.target.value })}
                    >
                      <option value="novel">作品</option>
                      <option value="user">成员</option>
                      <option value="post">帖子</option>
                      <option value="custom">自定义</option>
                    </select>
                    <input
                      className="input grow"
                      placeholder="对象 ID"
                      value={option.targetId}
                      disabled={form.status !== 'draft' && !!form.id}
                      onChange={(e) => setOption(index, { targetId: e.target.value })}
                    />
                    <input
                      className="input"
                      placeholder="显示名称"
                      value={option.label}
                      disabled={form.status !== 'draft' && !!form.id}
                      onChange={(e) => setOption(index, { label: e.target.value })}
                    />
                  </>
                )}
                {form.status === 'draft' || !form.id ? (
                  <button
                    type="button"
                    className="linklike"
                    onClick={() =>
                      setForm({
                        ...form,
                        options: form.options.filter((_, i) => i !== index),
                      })
                    }
                  >
                    删除
                  </button>
                ) : null}
              </div>
            ))}
            {form.status === 'draft' || !form.id ? (
              <button type="button" className="btn btn--ghost btn--sm" onClick={addOption}>
                添加候选对象
              </button>
            ) : (
              <p className="t-caption faint">当前已有投票，候选对象已锁定。</p>
            )}

            <div className="row gap-2" style={{ marginTop: 16 }}>
              <button type="button" className="btn btn--primary" onClick={() => void save()}>
                保存
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setForm(null)}>
                取消
              </button>
            </div>
          </div>
        ) : null}

        <div className="list" style={{ marginTop: 8 }}>
          {events.length === 0 ? (
            <p className="t-caption faint" style={{ padding: 16 }}>
              还没有投票活动，点右上角创建。
            </p>
          ) : null}
          {events.map((event) => {
            const total = event.counts.reduce((sum, c) => sum + c.count, 0)
            return (
              <div key={event.id} className="list__row list__row--plain" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <span className="list__title" style={{ display: 'block' }}>
                    {event.title}
                    <span className="t-tag faint"> · {event.phase}</span>
                  </span>
                  <span className="list__sub" style={{ display: 'block' }}>
                    {event.scope === 'bookshelf' ? '书架 x票' : '站内投票'} · {event.ticketName} ·{' '}
                    {event.options.length} 个候选 · 当前 {total} 票
                  </span>
                  <span className="t-caption faint" style={{ display: 'block', marginTop: 4 }}>
                    {new Date(event.startAt).toLocaleString()} → {new Date(event.endAt).toLocaleString()}
                  </span>
                  <div className="row gap-2" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => openEdit(event)}>
                      编辑
                    </button>
                    {event.phase === 'draft' ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => void setStatus(event, 'active')}
                      >
                        开始投票
                      </button>
                    ) : null}
                    {event.phase === 'active' ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => void setStatus(event, 'ended')}
                      >
                        提前结束
                      </button>
                    ) : null}
                    {event.rules.fixed.enabled ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => {
                          setGrant(event)
                          setGrantAmount('1')
                          setGrantNote('')
                        }}
                      >
                        发放票
                      </button>
                    ) : null}
                    {event.phase === 'ended' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => {
                            setAdjust(event)
                            setAdjustOption(event.options[0]?.id ?? '')
                            setAdjustDelta('1')
                            setAdjustReason('')
                          }}
                        >
                          调整票数
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => void publish(event)}
                        >
                          确认发布
                        </button>
                      </>
                    ) : null}
                    {event.phase === 'published' ? (
                      <span className="t-caption faint">已发布排行榜</span>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        </div>
      </div>

      <Sheet
        open={!!grant}
        title="发放票"
        onClose={() => setGrant(null)}
        footer={
          <button type="button" className="btn btn--primary" onClick={() => void submitGrant()}>
            确认发放
          </button>
        }
      >
        <p className="t-caption faint" style={{ marginBottom: 12 }}>
          会发给所有符合活动资格的成员；同一发放周期不会重复发同一张票。
        </p>
        <Field label="每人发放数量">
          <input
            className="input"
            type="number"
            min={1}
            max={100}
            value={grantAmount}
            onChange={(e) => setGrantAmount(e.target.value)}
          />
        </Field>
        <Field label="备注">
          <input className="input" value={grantNote} onChange={(e) => setGrantNote(e.target.value)} />
        </Field>
      </Sheet>

      <Sheet
        open={!!adjust}
        title="调整票数"
        onClose={() => setAdjust(null)}
        footer={
          <button type="button" className="btn btn--primary" onClick={() => void submitAdjust()}>
            确认调整
          </button>
        }
      >
        <Field label="候选对象">
          <select
            className="input"
            value={adjustOption}
            onChange={(e) => setAdjustOption(e.target.value)}
          >
            {adjust?.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="增减票数" hint="正数增加，负数减少">
          <input
            className="input"
            type="number"
            value={adjustDelta}
            onChange={(e) => setAdjustDelta(e.target.value)}
          />
        </Field>
        <Field label="调整原因">
          <input
            className="input"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
          />
        </Field>
      </Sheet>
    </>
  )
}
