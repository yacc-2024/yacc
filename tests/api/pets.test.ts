// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'node:module'
import { createNodeDb, type DB } from '../../server/db'
import { handleApi, type Env } from '../../server/app'
import { PET_SPECIES_SEED } from '../../server/petSpeciesSeed'
import { DEFAULT_PET_CONFIG, energyCostOf, ensurePetBalanceV2, ensurePetBalanceV3, ensurePetBalanceV4, ensurePetGrowthRebalance, ensurePetPityCountReset, ensurePetWeeklyTitles, powerOf } from '../../server/pets'
import { existsSync } from 'node:fs'

const nodeRequire = createRequire(import.meta.url)
const { DatabaseSync } = nodeRequire('node:sqlite') as {
  DatabaseSync: new (path: string) => never
}

const ADMIN_CODE = 'TEST-ADMIN-CODE'

let env: Env
let adminToken = ''

beforeEach(async () => {
  env = {
    db: createNodeDb(':memory:', DatabaseSync as never) as DB,
    adminCode: ADMIN_CODE,
    disableBootstrapSuper: '1',
  }
  adminToken = ''
  // 先触发一次建表 + 种子，然后把预置品种清空，让下面的测试用自己的品种池
  await call('GET', '/health')
  await env.db.prepare('DELETE FROM pet_species').run()
  await env.db.prepare("DELETE FROM settings WHERE key = 'pet_species_seed'").run()
})

interface Res<T = any> {
  status: number
  body: T
}

async function call<T = any>(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<Res<T>> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (token) headers.authorization = `Bearer ${token}`
  const res = await handleApi(
    new Request(`http://localhost/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  )
  return { status: res.status, body: await res.json() }
}

async function getAdmin(): Promise<string> {
  if (adminToken) return adminToken
  const res = await call('POST', '/auth/activate-admin', {
    code: ADMIN_CODE,
    name: '导演',
    password: 'abc123',
  })
  expect(res.status).toBe(200)
  adminToken = res.body.data.token
  return adminToken
}

async function makeKey(): Promise<string> {
  const res = await call('POST', '/admin/keys', { kind: 'member', count: 1, expiresInDays: 30 }, await getAdmin())
  expect(res.status).toBe(200)
  return res.body.data.keys[0]
}

interface Account {
  token: string
  id: string
  name: string
}

async function registerVerified(name: string): Promise<Account> {
  const key = await makeKey()
  const res = await call('POST', '/auth/register', { name, password: 'abc123', key })
  expect(res.status).toBe(200)
  const token = res.body.data.token as string
  const me = await call('GET', '/auth/me', undefined, token)
  return { token, id: me.body.data.user.id as string, name }
}

async function registerVisitor(name: string): Promise<Account> {
  const res = await call('POST', '/auth/register', { name, password: 'abc123' })
  expect(res.status).toBe(200)
  const token = res.body.data.token as string
  const me = await call('GET', '/auth/me', undefined, token)
  return { token, id: me.body.data.user.id as string, name }
}

async function setPoints(userId: string, points: number): Promise<void> {
  await env.db
    .prepare(
      `INSERT INTO user_stats (user_id, points, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET points = excluded.points`,
    )
    .bind(userId, points, new Date().toISOString())
    .run()
}

async function claimStarter(token: string): Promise<any> {
  const res = await call('POST', '/pets/starter', {}, token)
  expect(res.status).toBe(200)
  return res.body.data.pet
}

/** 让第一只灵宠到 10 级并触发开窝（通过正常 action 路径） */
async function openRoom(account: Account): Promise<void> {
  const me = await call('GET', '/pets/me', undefined, account.token)
  const pet = me.body.data.pets[0]
  await env.db
    .prepare('UPDATE pets SET level = 9, exp = 899, energy = 100, energy_max = 100 WHERE id = ?')
    .bind(pet.id)
    .run()
  const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, account.token)
  expect(res.status).toBe(200)
}

async function patchPet(id: string, fields: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(fields)
  const sql = `UPDATE pets SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`
  await env.db
    .prepare(sql)
    .bind(...keys.map((k) => fields[k]), id)
    .run()
}

describe('灵宠：配置与资格', () => {
  it('榜单公开可看，未登录也能读', async () => {
    const res = await call('GET', '/pets/leaderboard')
    expect(res.status).toBe(200)
    expect(res.body.data.scope).toBe('power')
    expect(Array.isArray(res.body.data.items)).toBe(true)
  })

  it('未登录 / 未认证不能领首只', async () => {
    expect((await call('POST', '/pets/starter', {})).status).toBe(401)
    const visitor = await registerVisitor('路人甲')
    const res = await call('POST', '/pets/starter', {}, visitor.token)
    expect(res.status).toBe(403)
  })

  it('认证成员免费领第一只，只能领一次', async () => {
    const a = await registerVerified('玩家一')
    const pet = await claimStarter(a.token)
    // 领首只送 300 经验 → 恰好升到 3 级（100 + 200）
    expect(pet.level).toBe(3)
    expect(pet.status).toBe('alive')
    expect(pet.shown).toBe(true)
    const again = await call('POST', '/pets/starter', {}, a.token)
    expect(again.status).toBe(400)
  })

  it('/pets/me 返回默认配置，五档概率合计 100%', async () => {
    const a = await registerVerified('玩家二')
    const res = await call('GET', '/pets/me', undefined, a.token)
    expect(res.status).toBe(200)
    const cfg = res.body.data.config
    const sum = Object.values(cfg.gacha.rates as Record<string, number>).reduce((s, n) => s + n, 0)
    expect(Math.abs(sum - 1)).toBeLessThan(0.001)
    expect(cfg.gacha.singleCost).toBe(20)
    expect(cfg.gacha.tenCost).toBe(180)
    expect(res.body.data.room.open).toBe(false)
  })
})

describe('灵宠：抽取与十连选一', () => {
  it('没领首只不能抽', async () => {
    const a = await registerVerified('抽卡甲')
    await setPoints(a.id, 1000)
    const res = await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    expect(res.status).toBe(400)
  })

  it('小窝满位时不能抽（领了首只但还没开窝）', async () => {
    const a = await registerVerified('抽卡乙')
    await claimStarter(a.token)
    await setPoints(a.id, 1000)
    const res = await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain('空位')
  })

  it('第一只到 10 级 → 开小窝；积分可解锁下一格', async () => {
    const a = await registerVerified('抽卡丙')
    await claimStarter(a.token)
    await openRoom(a)

    let me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.room.open).toBe(true)
    expect(me.body.data.room.slotsUnlocked).toBe(1)

    await setPoints(a.id, 500)
    const unlock = await call('POST', '/pets/slots/unlock', {}, a.token)
    expect(unlock.status).toBe(200)
    expect(unlock.body.data.slotsUnlocked).toBe(2)
    expect(unlock.body.data.cost).toBe(100)

    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.room.slotsUnlocked).toBe(2)
  })

  it('单抽扣分、得灵宠；满位 / 积分不足拒绝', async () => {
    const a = await registerVerified('抽卡丁')
    await claimStarter(a.token)
    await openRoom(a)

    await setPoints(a.id, 1000)
    const unlock = await call('POST', '/pets/slots/unlock', {}, a.token)
    expect(unlock.status).toBe(200) // 2 格，花 100
    const res = await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.pet.id).toBeTruthy()
    expect(res.body.data.cost).toBe(20)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pets.length).toBe(2)

    const stat = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(stat?.points)).toBe(880)

    // 已满 2 格 → 不能再抽
    const full = await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    expect(full.status).toBe(400)

    // 再开一格，把积分花到不够
    await setPoints(a.id, 1000)
    expect((await call('POST', '/pets/slots/unlock', {}, a.token)).status).toBe(200)
    await setPoints(a.id, 5)
    const poor = await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    expect(poor.status).toBe(400)
    expect(poor.body.error).toContain('积分不够')
  })

  it('十连出 10 张、保底至少 1 张史诗+，只能选 1 张', async () => {
    const a = await registerVerified('十连甲')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 100000)
    // 多开几个位置
    for (let i = 0; i < 3; i += 1) await call('POST', '/pets/slots/unlock', {}, a.token)

    const res = await call('POST', '/pets/draw', { mode: 'ten' }, a.token)
    expect(res.status).toBe(200)
    const batch = res.body.data.batch
    expect(batch.items.length).toBe(10)
    const high = batch.items.some((it: any) => ['epic', 'legend', 'collection'].includes(it.rarity))
    expect(high).toBe(true)

    const before = (await call('GET', '/pets/me', undefined, a.token)).body.data.pets.length
    const chosen = await call('POST', '/pets/draw/choose', { batchId: batch.id, index: 0 }, a.token)
    expect(chosen.status).toBe(200)
    const after = (await call('GET', '/pets/me', undefined, a.token)).body.data.pets.length
    expect(after).toBe(before + 1)

    // 同一批不能再选
    const twice = await call('POST', '/pets/draw/choose', { batchId: batch.id, index: 1 }, a.token)
    expect(twice.status).toBe(400)

    // 选完后没有待选批次
    const me2 = await call('GET', '/pets/me', undefined, a.token)
    expect(me2.body.data.pendingBatches.length).toBe(0)
  })

  it('十连后不选，结果仍在待选里', async () => {
    const a = await registerVerified('十连乙')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 100000)
    await call('POST', '/pets/slots/unlock', {}, a.token)

    const res = await call('POST', '/pets/draw', { mode: 'ten' }, a.token)
    expect(res.status).toBe(200)
    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pendingBatches.length).toBe(1)
    expect(me.body.data.pendingBatches[0].items.length).toBe(10)
  })
})

describe('灵宠：十连全部放弃（返还 10%）', () => {
  it('十连可全部放弃：返还 10% 积分、批次关闭、不能再选/再放弃', async () => {
    const a = await registerVerified('放弃甲')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 1000)
    await call('POST', '/pets/slots/unlock', {}, a.token) // 解锁第 2 格，花 100

    const draw = await call('POST', '/pets/draw', { mode: 'ten' }, a.token)
    expect(draw.status).toBe(200)
    const batchId = draw.body.data.batch.id

    const before = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(before?.points)).toBe(720)

    const res = await call('POST', '/pets/draw/abandon', { batchId }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.refunded).toBe(18) // 180 的 10%

    const after = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(after?.points)).toBe(738)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pendingBatches.length).toBe(0)
    expect(me.body.data.pets.length).toBe(1) // 没有拿到任何新灵宠

    // 放弃了就不能再选
    expect((await call('POST', '/pets/draw/choose', { batchId, index: 0 }, a.token)).status).toBe(400)
    // 也不能重复放弃
    expect((await call('POST', '/pets/draw/abandon', { batchId }, a.token)).status).toBe(400)
  })

  it('返还比例可以在后台改（改 20% → 返还 36）', async () => {
    const admin = await getAdmin()
    const changed = await call(
      'POST',
      '/admin/pets/config',
      { config: { gacha: { tenAbandonRefundRate: 0.2 } } },
      admin,
    )
    expect(changed.status).toBe(200)

    const a = await registerVerified('放弃乙')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 1000)
    await call('POST', '/pets/slots/unlock', {}, a.token)

    const draw = await call('POST', '/pets/draw', { mode: 'ten' }, a.token)
    const res = await call('POST', '/pets/draw/abandon', { batchId: draw.body.data.batch.id }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.refunded).toBe(36)
  })

  it('未登录 / 没认证不能放弃；不属于自己的批次也不能放弃', async () => {
    const a = await registerVerified('放弃丙')
    const b = await registerVerified('放弃丁')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 1000)
    await call('POST', '/pets/slots/unlock', {}, a.token)
    const draw = await call('POST', '/pets/draw', { mode: 'ten' }, a.token)
    const batchId = draw.body.data.batch.id

    expect((await call('POST', '/pets/draw/abandon', { batchId })).status).toBe(401)
    expect((await call('POST', '/pets/draw/abandon', { batchId }, b.token)).status).toBe(404)
  })
})

describe('灵宠：行动、升级与形态', () => {
  it('冥想耗精力、涨智力、涨经验；冷却中不能重复', async () => {
    const a = await registerVerified('冥想甲')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.pet.energy).toBe(pet.energy - 10)
    expect(res.body.data.pet.intel).toBeGreaterThan(pet.intel)
    expect(res.body.data.pet.exp).toBeGreaterThan(0)

    const again = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(again.status).toBe(400)
    expect(again.body.error).toContain('冷却')
  })

  it('精力不足不能行动', async () => {
    const a = await registerVerified('冥想乙')
    const pet = await claimStarter(a.token)
    await patchPet(pet.id, { energy: 0 })
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.status).toBe(400)
  })

  it('升级：经验 = 等级×100，升级后属性成长、战力重算', async () => {
    const a = await registerVerified('升级甲')
    const pet = await claimStarter(a.token) // 领首只 300 经验 → 3 级
    expect(pet.level).toBe(3)
    // 3 级升 4 级需要 300；给 280，再加一次冥想的经验就升级
    await patchPet(pet.id, { exp: 280, base_atk: 100000, base_def: 100000 })
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.pet.level).toBe(4)
    expect(res.body.data.pet.exp).toBe(res.body.data.gains.exp - 20)
    expect(res.body.data.pet.atk).toBeGreaterThan(pet.atk)
    expect(res.body.data.pet.power).toBeGreaterThan(pet.power)
  })

  it('第一只到 10 级就开小窝', async () => {
    const a = await registerVerified('升级乙')
    await claimStarter(a.token)
    await openRoom(a)
    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.room.open).toBe(true)
  })

  it('不同稀有度等级上限不同；到上限后经验不再增加', async () => {
    const a = await registerVerified('升级丙')
    const pet = await claimStarter(a.token)
    await patchPet(pet.id, { level: 150, exp: 0, rarity: 'common' })
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.pet.level).toBe(150)
    expect(res.body.data.pet.exp).toBe(0)
    expect(res.body.data.pet.expNext).toBe(null)
  })
})

describe('灵宠：对战', () => {
  it('挑战成功后败者死亡、胜者得经验与积分、对方收到通知', async () => {
    const a = await registerVerified('对战甲')
    const b = await registerVerified('对战乙')
    const aPet = await claimStarter(a.token)
    const bPet = await claimStarter(b.token)

    // 把攻击方调成必赢
    await patchPet(aPet.id, { atk: 999999, def: 999999, hp: 999999, intel: 999999, power: 999999 })
    await setPoints(a.id, 0)

    const res = await call('POST', `/pets/${aPet.id}/battle`, { targetPetId: bPet.id }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.winnerSide).toBe('attacker')

    const defender = await env.db.prepare('SELECT status FROM pets WHERE id = ?').bind(bPet.id).first<{ status: string }>()
    expect(defender?.status).toBe('dead')

    const pointsRow = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(pointsRow?.points)).toBe(2)

    const notice = await env.db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'pet_battle'")
      .bind(b.id)
      .first<{ n: number }>()
    expect(Number(notice?.n)).toBe(1)

    // 同一对手今天不能再打
    const again = await call('POST', `/pets/${aPet.id}/battle`, { targetPetId: bPet.id }, a.token)
    expect(again.status).toBe(400)
  })

  it('不能挑战自己 / 死亡灵宠', async () => {
    const a = await registerVerified('对战丙')
    const pet = await claimStarter(a.token)
    const self = await call('POST', `/pets/${pet.id}/battle`, { targetPetId: pet.id }, a.token)
    expect(self.status).toBe(400)

    await patchPet(pet.id, { status: 'dead' })
    const dead = await call('POST', `/pets/${pet.id}/battle`, { targetPetId: pet.id }, a.token)
    expect(dead.status).toBe(400)
  })

  it('试炼对手：新手首战必赢并推进任务', async () => {
    const a = await registerVerified('对战丁')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/pets/${pet.id}/battle`, { trial: true }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.winnerSide).toBe('attacker')

    const me = await call('GET', '/pets/me', undefined, a.token)
    const quest = me.body.data.quests.find((q: any) => q.key === 'first_battle')
    expect(quest.completed).toBe(true)
  })
})

describe('灵宠：新手任务链', () => {
  it('首只 → 冥想×2 / 修炼×2 / 探险×2 → 看两个榜 → 首次对战 → 到 10 级并开窝', async () => {
    const a = await registerVerified('新手甲')
    const pet = await claimStarter(a.token)
    expect(pet.level).toBe(3)

    const kinds: Array<'meditate' | 'train' | 'explore'> = ['meditate', 'train', 'explore']
    for (const kind of kinds) {
      for (let i = 0; i < 2; i += 1) {
        // 清掉冷却，方便同一天里连续做完任务
        await env.db.prepare('DELETE FROM pet_actions WHERE pet_id = ?').bind(pet.id).run()
        const res = await call('POST', `/pets/${pet.id}/action`, { kind }, a.token)
        expect(res.status).toBe(200)
      }
    }

    expect((await call('GET', '/pets/leaderboard?scope=power', undefined, a.token)).status).toBe(200)
    expect((await call('GET', '/pets/leaderboard?scope=deify', undefined, a.token)).status).toBe(200)
    await env.db.prepare('DELETE FROM pet_actions WHERE pet_id = ?').bind(pet.id).run()
    const battle = await call('POST', `/pets/${pet.id}/battle`, { trial: true }, a.token)
    expect(battle.status).toBe(200)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.quests.every((q: any) => q.completed)).toBe(true)
    expect(me.body.data.pets[0].level).toBeGreaterThanOrEqual(10)
    expect(me.body.data.room.open).toBe(true)
  })
})

describe('灵宠：新手任务保底 Lv.10', () => {
  it('还没领灵宠时看榜不会消耗「查看战力榜/封神榜」任务', async () => {
    const a = await registerVerified('保底甲')
    // 还没领首只，先看榜 + 调 quest view
    expect((await call('GET', '/pets/leaderboard', undefined, a.token)).status).toBe(200)
    expect((await call('POST', '/pets/quests/view', { scope: 'deify' }, a.token)).status).toBe(200)

    let me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.quests.find((q: any) => q.key === 'view_power_rank').completed).toBe(false)
    expect(me.body.data.quests.find((q: any) => q.key === 'view_power_rank').progress).toBe(0)
    expect(me.body.data.quests.find((q: any) => q.key === 'view_deify_rank').completed).toBe(false)

    // 领了首只之后再看榜，任务正常完成
    await claimStarter(a.token)
    await call('GET', '/pets/leaderboard', undefined, a.token)
    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.quests.find((q: any) => q.key === 'view_power_rank').completed).toBe(true)
  })

  it('新手任务全完成后，即使经验被漏发也会保底补到 Lv.10', async () => {
    const a = await registerVerified('保底乙')
    const pet = await claimStarter(a.token)
    expect(pet.level).toBe(3)

    const now = new Date().toISOString()
    for (const key of ['meditate', 'train', 'explore', 'view_power_rank', 'view_deify_rank', 'first_battle']) {
      await env.db
        .prepare(
          `INSERT INTO pet_quests (user_id, quest_key, progress, completed_at) VALUES (?, ?, 99, ?)
           ON CONFLICT(user_id, quest_key) DO UPDATE SET progress = 99, completed_at = ?`,
        )
        .bind(a.id, key, now, now)
        .run()
    }

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pets[0].level).toBeGreaterThanOrEqual(10)
  })

  it('所有稀有度（普通→典藏）的新手任务保底都能到 Lv.10', async () => {
    const rarityNames: Record<string, string> = {
      common: '保底普',
      rare: '保底稀',
      epic: '保底史',
      legend: '保底传',
      collection: '保底典',
    }
    for (const rarity of ['common', 'rare', 'epic', 'legend', 'collection']) {
      const a = await registerVerified(rarityNames[rarity])
      const pet = await claimStarter(a.token)
      await env.db.prepare('UPDATE pets SET rarity = ? WHERE id = ?').bind(rarity, pet.id).run()

      const now = new Date().toISOString()
      for (const key of ['meditate', 'train', 'explore', 'view_power_rank', 'view_deify_rank', 'first_battle']) {
        await env.db
          .prepare(
            `INSERT INTO pet_quests (user_id, quest_key, progress, completed_at) VALUES (?, ?, 99, ?)
             ON CONFLICT(user_id, quest_key) DO UPDATE SET progress = 99, completed_at = ?`,
          )
          .bind(a.id, key, now, now)
          .run()
      }

      const me = await call('GET', '/pets/me', undefined, a.token)
      expect(me.body.data.pets[0].level).toBeGreaterThanOrEqual(10)
    }
  })
})

describe('灵宠：榜单与封神', () => {
  it('战力榜按战力降序，最多 20 名', async () => {
    const a = await registerVerified('榜单甲')
    const pet = await claimStarter(a.token)
    await patchPet(pet.id, { power: 777777 })

    const res = await call('GET', '/pets/leaderboard?scope=power')
    expect(res.status).toBe(200)
    expect(res.body.data.items.length).toBeLessThanOrEqual(20)
    expect(res.body.data.items[0].power).toBe(777777)
    expect(res.body.data.items[0].owner.name).toBe('榜单甲')
  })

  it('等级 1000 + 战力 1888888 + 超级体 → 自动封神', async () => {
    const a = await registerVerified('封神甲')
    const pet = await claimStarter(a.token)
    await patchPet(pet.id, {
      rarity: 'legend',
      level: 999,
      exp: 999 * 100 - 10,
      atk: 2000000,
      def: 2000000,
      hp: 1000000,
      intel: 1000000,
      power: 2000000,
      energy: 100,
      energy_max: 100,
    })
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.pet.level).toBe(1000)
    expect(res.body.data.pet.form).toBe('super')
    expect(res.body.data.pet.deifiedAt).toBeTruthy()

    const board = await call('GET', '/pets/leaderboard?scope=deify')
    expect(board.body.data.items.some((p: any) => p.id === pet.id)).toBe(true)
  })
})

describe('灵宠：品种与图片', () => {
  const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

  it('管理员新增品种、上传图片；抽到的灵宠用品种名与图片', async () => {
    const admin = await getAdmin()
    const created = await call(
      'POST',
      '/admin/pet-species',
      { name: '焰尾狐', description: '火红的尾巴' },
      admin,
    )
    expect(created.status).toBe(200)
    const sp = created.body.data.species
    expect(sp.name).toBe('焰尾狐')

    const up = await call(
      'POST',
      `/admin/pet-species/${sp.id}/image`,
      { mime: 'image/png', content: PNG, name: 'fox.png' },
      admin,
    )
    expect(up.status).toBe(200)

    const imgRes = await handleApi(
      new Request(`http://localhost/api/pet-species/${sp.id}/image`),
      env,
    )
    expect(imgRes.status).toBe(200)
    expect(imgRes.headers.get('content-type')).toContain('image/png')

    const a = await registerVerified('品种甲')
    const pet = await claimStarter(a.token)
    expect(pet.species.id).toBe(sp.id)
    expect(pet.species.name).toBe('焰尾狐')
    expect(pet.name).toBe('焰尾狐')
    expect(pet.species.imageUrl).toContain(`/api/pet-species/${sp.id}/image`)
  })

  it('停用的品种不会被抽到；没有品种时仍用原来的随机名', async () => {
    const admin = await getAdmin()
    const created = await call('POST', '/admin/pet-species', { name: '青藤鹿' }, admin)
    const sp = created.body.data.species
    await call('POST', '/admin/pet-species', { id: sp.id, name: sp.name, active: false }, admin)

    const a = await registerVerified('品种乙')
    const pet = await claimStarter(a.token)
    expect(pet.species).toBe(null)
    expect(pet.name).not.toBe('青藤鹿')
  })

  it('非管理员不能新增品种或上传图片', async () => {
    const a = await registerVerified('品种丙')
    const create = await call('POST', '/admin/pet-species', { name: '黑名单' }, a.token)
    expect(create.status).toBe(403)
    const upload = await call(
      'POST',
      '/admin/pet-species/abc/image',
      { mime: 'image/png', content: PNG },
      a.token,
    )
    expect(upload.status).toBe(403)
  })

  it('品种图片只接受图片格式，拒绝非图片', async () => {
    const admin = await getAdmin()
    const created = await call('POST', '/admin/pet-species', { name: '测试兽' }, admin)
    const sp = created.body.data.species
    const bad = await call(
      'POST',
      `/admin/pet-species/${sp.id}/image`,
      { mime: 'text/plain', content: PNG },
      admin,
    )
    expect(bad.status).toBe(400)
  })

  it('有灵宠在用的品种不能删除', async () => {
    const admin = await getAdmin()
    const created = await call('POST', '/admin/pet-species', { name: '云影' }, admin)
    const sp = created.body.data.species
    const a = await registerVerified('品种丁')
    await claimStarter(a.token)
    const del = await call('DELETE', `/admin/pet-species/${sp.id}`, {}, admin)
    expect(del.status).toBe(400)
  })
})

describe('灵宠：查看榜单任务', () => {
  it('POST /pets/quests/view 能完成「查看战力榜」「查看封神榜」', async () => {
    const a = await registerVerified('查榜甲')
    await claimStarter(a.token)

    const power = await call('POST', '/pets/quests/view', { scope: 'power' }, a.token)
    expect(power.status).toBe(200)
    let me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.quests.find((q: any) => q.key === 'view_power_rank').completed).toBe(true)

    const deify = await call('POST', '/pets/quests/view', { scope: 'deify' }, a.token)
    expect(deify.status).toBe(200)
    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.quests.find((q: any) => q.key === 'view_deify_rank').completed).toBe(true)

    // 没认证不能领这个任务进度
    const visitor = await registerVisitor('查榜乙')
    const denied = await call('POST', '/pets/quests/view', { scope: 'power' }, visitor.token)
    expect(denied.status).toBe(403)

    const bad = await call('POST', '/pets/quests/view', { scope: 'nope' }, a.token)
    expect(bad.status).toBe(400)
  })
})

describe('灵宠：数值平衡 v3（稀有以上初始战力档下调）', () => {
  it('五档初始战力正好落在新标准区间里', () => {
    const bands: Record<string, [number, number]> = {
      common: [150, 2000],
      rare: [1500, 4000],
      epic: [3000, 8000],
      legend: [5000, 10000],
      collection: [8000, 15000],
    }
    for (const r of ['common', 'rare', 'epic', 'legend', 'collection'] as const) {
      const rg = DEFAULT_PET_CONFIG.stats.initialRanges[r]
      const lo = powerOf(
        { atk: rg.atk[0], def: rg.def[0], hp: rg.hp[0], intel: rg.intel[0] },
        DEFAULT_PET_CONFIG,
      )
      const hi = powerOf(
        { atk: rg.atk[1], def: rg.def[1], hp: rg.hp[1], intel: rg.intel[1] },
        DEFAULT_PET_CONFIG,
      )
      expect(lo).toBe(bands[r][0])
      expect(hi).toBe(bands[r][1])
    }
    expect(DEFAULT_PET_CONFIG.balanceVersion).toBe(5)
    expect(DEFAULT_PET_CONFIG.stats.initialRanges.common.atk[1]).toBe(100)
    expect(DEFAULT_PET_CONFIG.stats.initialRanges.legend.atk[1]).toBe(500)

    // 品质概率：55/35/15/5/0.1 按相对权重归一化
    const rates = DEFAULT_PET_CONFIG.gacha.rates
    expect(rates.common + rates.rare + rates.epic + rates.legend + rates.collection).toBeCloseTo(1, 10)
    expect(rates.common).toBeCloseTo(55 / 110.1, 10)
    expect(rates.rare).toBeCloseTo(35 / 110.1, 10)
    expect(rates.epic).toBeCloseTo(15 / 110.1, 10)
    expect(rates.legend).toBeCloseTo(5 / 110.1, 10)
    expect(rates.collection).toBeCloseTo(0.1 / 110.1, 10)
  })

  it('v3 迁移：旧传说的数值被压进新的 5000–10000 档', async () => {
    const a = await registerVerified('迁移甲')
    const pet = await claimStarter(a.token)
    // 伪造一只「旧 v2 传说」灵宠：power ≈ 36320（旧 28888–58888 档里中等）
    await env.db
      .prepare(
        `UPDATE pets SET rarity = 'legend', atk = 2000, def = 1500, hp = 30000, intel = 800,
           base_atk = 2000, base_def = 1500, base_hp = 30000, base_intel = 800 WHERE id = ?`,
      )
      .bind(pet.id)
      .run()
    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_balance_version'").run()
    await ensurePetBalanceV3(env.db)

    const row = await env.db
      .prepare('SELECT atk, def, hp, intel, power FROM pets WHERE id = ?')
      .bind(pet.id)
      .first<{ atk: number; def: number; hp: number; intel: number; power: number }>()
    expect(row?.power).toBeGreaterThanOrEqual(5000)
    expect(row?.power).toBeLessThanOrEqual(10000)
    // 新档位对应下比原来小很多
    expect(row!.atk).toBeLessThan(2000)
    expect(row!.hp).toBeLessThan(30000)
  })

  it('迁移版本只增：v3 之后再调 v2 / v3 不会重复改数值（防循环压扁）', async () => {
    const a = await registerVerified('迁移乙')
    const pet = await claimStarter(a.token)
    const before = await env.db
      .prepare('SELECT atk, def, hp, intel, power FROM pets WHERE id = ?')
      .bind(pet.id)
      .first<{ atk: number; def: number; hp: number; intel: number; power: number }>()

    await ensurePetBalanceV2(env.db)
    await ensurePetBalanceV3(env.db)

    const after = await env.db
      .prepare('SELECT atk, def, hp, intel, power FROM pets WHERE id = ?')
      .bind(pet.id)
      .first<{ atk: number; def: number; hp: number; intel: number; power: number }>()
    expect(after).toEqual(before)

    const mark = await env.db
      .prepare("SELECT value FROM settings WHERE key = 'pet_balance_version'")
      .first<{ value: string }>()
    expect(mark?.value).toBe('4')
  })

  it('v4 repair: collapsed pets re-spread within their band', async () => {
    const a = await registerVerified('\u4fee\u590d\u7532')
    const pet = await claimStarter(a.token)
    await env.db
      .prepare(
        'UPDATE pets SET rarity = ?, atk = 150, def = 150, hp = 1800, intel = 120, base_atk = 150, base_def = 150, base_hp = 1800, base_intel = 120, power = 3000 WHERE id = ?',
      )
      .bind('epic', pet.id)
      .run()
    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_balance_version'").run()
    await ensurePetBalanceV4(env.db)

    const row = await env.db
      .prepare('SELECT power FROM pets WHERE id = ?')
      .bind(pet.id)
      .first<{ power: number }>()
    expect(row!.power).toBeGreaterThanOrEqual(3000)
    expect(row!.power).toBeLessThanOrEqual(8000)
    expect(row!.power).toBeGreaterThan(3000)

    const again = await env.db.prepare('SELECT power FROM pets WHERE id = ?').bind(pet.id).first()
    await ensurePetBalanceV4(env.db)
    const after = await env.db.prepare('SELECT power FROM pets WHERE id = ?').bind(pet.id).first()
    expect(after).toEqual(again)
  })
})

describe('灵宠：每日签到 / 灵宠商店 / 个人仓库', () => {
  it('每日首次打开灵宠界面自动签到：+1000 积分、经验丹×10、复活卡×10；同一天不重复', async () => {
    const a = await registerVerified('签到甲')
    await claimStarter(a.token)
    const beforeRow = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    const before = Number(beforeRow?.points ?? 0)

    const me1 = await call('GET', '/pets/me', undefined, a.token)
    expect(me1.body.data.checkin.justChecked).toBe(true)
    expect(me1.body.data.checkin.reward.points).toBe(1000)
    const rewardCounts = Object.fromEntries(
      me1.body.data.checkin.reward.items.map((it: any) => [it.itemId, it.count]),
    )
    expect(rewardCounts.exp_pill).toBe(10)
    expect(rewardCounts.revive_card).toBe(10)
    const afterRow = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(afterRow?.points)).toBe(before + 1000)

    const inv = me1.body.data.inventory
    expect(inv.find((x: any) => x.itemId === 'exp_pill').count).toBe(10)
    expect(inv.find((x: any) => x.itemId === 'revive_card').count).toBe(10)

    const me2 = await call('GET', '/pets/me', undefined, a.token)
    expect(me2.body.data.checkin.justChecked).toBe(false)
    const after2 = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(after2?.points)).toBe(before + 1000)
  })

  it('灵宠商店：默认有经验丹 / 复活卡，花积分买道具进仓库', async () => {
    const a = await registerVerified('商店甲')
    await claimStarter(a.token)
    const shop = await call('GET', '/pets/shop')
    expect(shop.status).toBe(200)
    const ids = shop.body.data.items.map((x: any) => x.id)
    expect(ids).toContain('exp_pill')
    expect(ids).toContain('revive_card')

    await setPoints(a.id, 1000)
    const buy = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 1 }, a.token)
    expect(buy.status).toBe(200)
    expect(buy.body.data.spent).toBe(100)

    const row = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(row?.points)).toBe(900)
    const inv = await env.db
      .prepare('SELECT count FROM pet_inventory WHERE user_id = ? AND item_id = ?')
      .bind(a.id, 'exp_pill')
      .first<{ count: number }>()
    expect(Number(inv?.count)).toBe(1)
  })

  it('经验丹：使用后灵宠加经验、仓库 -1；复活卡：只能复活死亡的灵宠', async () => {
    const a = await registerVerified('道具甲')
    const pet = await claimStarter(a.token)
    const me = await call('GET', '/pets/me', undefined, a.token) // 触发签到拿道具
    const before = me.body.data.pets[0]

    const useExp = await call('POST', `/pets/${pet.id}/use`, { itemId: 'exp_pill' }, a.token)
    expect(useExp.status).toBe(200)
    expect(useExp.body.data.remaining).toBe(9)
    const after = useExp.body.data.pet
    expect(after.level > before.level || after.exp > before.exp).toBe(true)

    // 复活卡在灵宠活着时不能用
    const bad = await call('POST', `/pets/${pet.id}/use`, { itemId: 'revive_card' }, a.token)
    expect(bad.status).toBe(400)

    // 把它弄死再复活
    const admin = await getAdmin()
    await call('POST', `/admin/pets/${pet.id}`, { status: 'dead' }, admin)
    const revive = await call('POST', `/pets/${pet.id}/use`, { itemId: 'revive_card' }, a.token)
    expect(revive.status).toBe(200)
    expect(revive.body.data.pet.status).toBe('alive')
    expect(revive.body.data.remaining).toBe(9)
  })

  it('后台可新增 / 修改道具价格；下架后商店不显示', async () => {
    const admin = await getAdmin()
    const got = await call('GET', '/admin/pet-items', undefined, admin)
    expect(got.body.data.items.length).toBe(5)

    const created = await call(
      'POST',
      '/admin/pet-items',
      { name: '测试丹', description: '测试', kind: 'exp_pill', value: 50, price: 20, active: true },
      admin,
    )
    expect(created.status).toBe(200)
    const item = created.body.data.item
    let shop = await call('GET', '/pets/shop')
    expect(shop.body.data.items.some((x: any) => x.id === item.id)).toBe(true)

    await call('POST', '/admin/pet-items', { id: item.id, name: '测试丹', kind: 'exp_pill', value: 50, price: 33, active: true }, admin)
    shop = await call('GET', '/pets/shop')
    expect(shop.body.data.items.find((x: any) => x.id === item.id).price).toBe(33)

    await call('POST', '/admin/pet-items', { id: item.id, name: '测试丹', kind: 'exp_pill', value: 50, price: 33, active: false }, admin)
    shop = await call('GET', '/pets/shop')
    expect(shop.body.data.items.some((x: any) => x.id === item.id)).toBe(false)

    const a = await registerVerified('商店乙')
    const denied = await call('POST', '/admin/pet-items', { name: 'x', kind: 'exp_pill', price: 1 }, a.token)
    expect(denied.status).toBe(403)
  })
})

describe('灵宠：经验丹批量使用', () => {
  it('一次可以对同一只灵宠用多颗经验丹', async () => {
    const a = await registerVerified('批量甲')
    const pet = await claimStarter(a.token)
    await call('GET', '/pets/me', undefined, a.token) // 签到拿 10 颗经验丹

    const res = await call(
      'POST',
      `/pets/${pet.id}/use`,
      { itemId: 'exp_pill', count: 3 },
      a.token,
    )
    expect(res.status).toBe(200)
    expect(res.body.data.used).toBe(3)
    expect(res.body.data.remaining).toBe(7)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.inventory.find((x: any) => x.itemId === 'exp_pill').count).toBe(7)

    const tooMany = await call(
      'POST',
      `/pets/${pet.id}/use`,
      { itemId: 'exp_pill', count: 999 },
      a.token,
    )
    expect(tooMany.status).toBe(400)
  })
})

describe('灵宠：精力恢复制与精力丹', () => {
  it('精力上限统一 100，且随时间自动恢复（每 5 分钟 +1）', async () => {
    const a = await registerVerified('精力甲')
    const pet = await claimStarter(a.token)
    expect(pet.energyMax).toBe(100)

    await env.db
      .prepare('UPDATE pets SET energy = 50, energy_at = ? WHERE id = ?')
      .bind(new Date(Date.now() - 25 * 60_000).toISOString(), pet.id)
      .run()
    const me = await call('GET', '/pets/me', undefined, a.token)
    const p = me.body.data.pets.find((x: any) => x.id === pet.id)
    expect(p.energy).toBe(55)
  })

  it('等级越高，行动所需精力越少', async () => {
    expect(energyCostOf(10, 1, DEFAULT_PET_CONFIG)).toBe(10)
    expect(energyCostOf(10, 100, DEFAULT_PET_CONFIG)).toBe(5)
    expect(energyCostOf(10, 1000, DEFAULT_PET_CONFIG)).toBe(2)

    const a = await registerVerified('精力乙')
    const pet = await claimStarter(a.token) // Lv.3
    await patchPet(pet.id, { level: 100, energy: 100 })
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'explore' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.pet.energy).toBe(100 - energyCostOf(20, 100, DEFAULT_PET_CONFIG))
  })

  it('聚气丹回复 50% 精力；九转回灵丹回满并触发「灵光护体」增益', async () => {
    const a = await registerVerified('精力丹甲')
    const pet = await claimStarter(a.token)
    await setPoints(a.id, 2000)
    const buyLow = await call('POST', '/pets/shop/buy', { itemId: 'energy_pill_low' }, a.token)
    expect(buyLow.status).toBe(200)
    const buyHigh = await call('POST', '/pets/shop/buy', { itemId: 'energy_pill_high' }, a.token)
    expect(buyHigh.status).toBe(200)

    const admin = await getAdmin()
    await call('POST', '/admin/pets/config', { config: { energyBuff: { chance: 1 } } }, admin)

    const now = new Date().toISOString()
    await env.db.prepare('UPDATE pets SET energy = 20, energy_at = ? WHERE id = ?').bind(now, pet.id).run()
    const low = await call('POST', `/pets/${pet.id}/use`, { itemId: 'energy_pill_low' }, a.token)
    expect(low.status).toBe(200)
    expect(low.body.data.pet.energy).toBe(70)

    await env.db.prepare('UPDATE pets SET energy = 5, energy_at = ? WHERE id = ?').bind(now, pet.id).run()
    const high = await call('POST', `/pets/${pet.id}/use`, { itemId: 'energy_pill_high' }, a.token)
    expect(high.status).toBe(200)
    expect(high.body.data.pet.energy).toBe(100)
    expect(high.body.data.buffApplied).toBe(true)
    expect(high.body.data.pet.buff.mult).toBe(1.5)
  })
})

describe('管理员：代批其他成员的设备登录授权申请', () => {
  it('管理员能看到待处理的登录申请并代为批准，申请设备拿到 token', async () => {
    const a = await registerVerified('设备甲')
    const admin = await getAdmin()
    await env.db
      .prepare(
        'INSERT INTO login_requests (id, user_id, device, device_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind('reqtest01', a.id, '测试手机', 'test-device-01', 'pending', new Date().toISOString())
      .run()

    const list = await call('GET', '/admin/login-requests', undefined, admin)
    expect(list.status).toBe(200)
    expect(list.body.data.requests.some((r: any) => r.id === 'reqtest01')).toBe(true)
    const row = list.body.data.requests.find((r: any) => r.id === 'reqtest01')
    expect(row.userName).toBeTruthy()

    const denied = await call('POST', '/admin/login-requests/reqtest01', { action: 'approve' }, a.token)
    expect(denied.status).toBe(403)

    const approved = await call(
      'POST',
      '/admin/login-requests/reqtest01',
      { action: 'approve', mode: 'concurrent' },
      admin,
    )
    expect(approved.status).toBe(200)

    const st = await call('GET', '/auth/request-status?id=reqtest01')
    expect(st.body.data.status).toBe('approved')
    expect(st.body.data.token).toBeTruthy()
  })
})

describe('灵宠：商店批量购买', () => {
  it('一次买 3 个按单价×数量扣积分、库存加 3，超量/积分不足被拒', async () => {
    const a = await registerVerified('商店批甲')
    await claimStarter(a.token)
    await setPoints(a.id, 1000)

    const res = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 3 }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.spent).toBe(300)
    expect(res.body.data.count).toBe(3)

    const pointsRow = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(pointsRow?.points)).toBe(700)
    const invRow = await env.db
      .prepare('SELECT count FROM pet_inventory WHERE user_id = ? AND item_id = ?')
      .bind(a.id, 'exp_pill')
      .first<{ count: number }>()
    expect(Number(invRow?.count)).toBe(3)

    const over = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 100 }, a.token)
    expect(over.status).toBe(400)
    const poor = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 50 }, a.token)
    expect(poor.status).toBe(400)
  })
})

describe('灵宠商店：限购', () => {
  it('管理员设置限购数量后，每人累计不能超买；可关闭限购', async () => {
    const a = await registerVerified('限购甲')
    await claimStarter(a.token)
    await setPoints(a.id, 1000)
    const admin = await getAdmin()

    const got = await call('GET', '/admin/pet-items', undefined, admin)
    const item = got.body.data.items.find((x: any) => x.id === 'exp_pill')
    expect(item.limitEnabled).toBe(false)

    const saved = await call(
      'POST',
      '/admin/pet-items',
      { ...item, limitEnabled: true, limitCount: 2 },
      admin,
    )
    expect(saved.status).toBe(200)
    expect(saved.body.data.item.limitEnabled).toBe(true)
    expect(saved.body.data.item.limitCount).toBe(2)

    const buy2 = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 2 }, a.token)
    expect(buy2.status).toBe(200)
    expect(buy2.body.data.limitLeft).toBe(0)

    const buy3 = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 1 }, a.token)
    expect(buy3.status).toBe(400)
    expect(buy3.body.error).toContain('限购')

    const shop = await call('GET', '/pets/shop', undefined, a.token)
    const view = shop.body.data.items.find((x: any) => x.id === 'exp_pill')
    expect(view.bought).toBe(2)
    expect(view.limitLeft).toBe(0)
    expect(view.limitEnabled).toBe(true)
    expect(view.limitCount).toBe(2)

    // 关闭限购后可以继续买
    await call(
      'POST',
      '/admin/pet-items',
      { ...item, limitEnabled: false, limitCount: 2 },
      admin,
    )
    const buyMore = await call('POST', '/pets/shop/buy', { itemId: 'exp_pill', count: 1 }, a.token)
    expect(buyMore.status).toBe(200)
  })
})

describe('管理员：数值配置可调', () => {
  it('后台改签到积分和签到道具后，签到按新配置发放', async () => {
    const a = await registerVerified('配置签到甲')
    await claimStarter(a.token)
    const admin = await getAdmin()
    const saved = await call(
      'POST',
      '/admin/pets/config',
      {
        config: {
          checkin: {
            points: 777,
            items: [
              { itemId: 'exp_pill', count: 2 },
              { itemId: 'energy_pill_low', count: 3 },
            ],
          },
        },
      },
      admin,
    )
    expect(saved.status).toBe(200)

    const beforeRow = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    const before = Number(beforeRow?.points ?? 0)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.checkin.justChecked).toBe(true)
    expect(me.body.data.checkin.reward.points).toBe(777)
    const counts = Object.fromEntries(
      me.body.data.checkin.reward.items.map((it: any) => [it.itemId, it.count]),
    )
    expect(counts.exp_pill).toBe(2)
    expect(counts.energy_pill_low).toBe(3)

    const inv = Object.fromEntries(
      me.body.data.inventory.map((it: any) => [it.itemId, it.count]),
    )
    expect(inv.exp_pill).toBe(2)
    expect(inv.energy_pill_low).toBe(3)

    const afterRow = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(afterRow?.points)).toBe(before + 777)
  })
})

describe('会员积分兑换普通积分（1:10）', () => {
  it('1 会员积分 → 10 普通积分，可选择兑换数量；不够会被拒', async () => {
    const a = await registerVerified('兑换甲')
    await setPoints(a.id, 10)
    await env.db.prepare('UPDATE user_stats SET member_points = 100 WHERE user_id = ?').bind(a.id).run()

    const res = await call('POST', '/store/exchange', { amount: 7 }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.rate).toBe(10)
    expect(res.body.data.addedPoints).toBe(70)
    expect(res.body.data.points).toBe(80)
    expect(res.body.data.memberPoints).toBe(93)

    const zero = await call('POST', '/store/exchange', { amount: 0 }, a.token)
    expect(zero.status).toBe(400)
    const tooMuch = await call('POST', '/store/exchange', { amount: 1000 }, a.token)
    expect(tooMuch.status).toBe(400)
  })
})

describe('管理员：会员积分兑换比例可改', () => {
  it('默认 1:10，管理员改成 1:5 后商城展示和兑换都按新比例', async () => {
    const a = await registerVerified('比例甲')
    await setPoints(a.id, 0)
    await env.db.prepare('UPDATE user_stats SET member_points = 10 WHERE user_id = ?').bind(a.id).run()
    const admin = await getAdmin()

    const def = await call('GET', '/admin/exchange-rate', undefined, admin)
    expect(def.status).toBe(200)
    expect(def.body.data.rate).toBe(10)

    const set = await call('POST', '/admin/exchange-rate', { rate: 5 }, admin)
    expect(set.status).toBe(200)
    const store = await call('GET', '/store', undefined, a.token)
    expect(store.body.data.exchangeRate).toBe(5)

    const ex = await call('POST', '/store/exchange', { amount: 2 }, a.token)
    expect(ex.status).toBe(200)
    expect(ex.body.data.addedPoints).toBe(10)

    const bad = await call('POST', '/admin/exchange-rate', { rate: 0 }, admin)
    expect(bad.status).toBe(400)
    const denied = await call('POST', '/admin/exchange-rate', { rate: 5 }, a.token)
    expect(denied.status).toBe(403)
  })
})

describe('灵宠：行动随机事件', () => {
  it('增益事件：行动后获得有期限的经验倍率效果', async () => {
    const admin = await getAdmin()
    const saved = await call(
      'POST',
      '/admin/pets/config',
      {
        config: {
          randomEvents: {
            chance: 1,
            events: [
              {
                id: 'ev_buff',
                name: '测试增益',
                kind: 'buff',
                weight: 1,
                text: '测试',
                options: [],
                answer: 0,
                outcome: { name: '测试增益', expMul: 1.5, minutes: 60 },
              },
            ],
          },
        },
      },
      admin,
    )
    expect(saved.status).toBe(200)

    const a = await registerVerified('事件甲')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.status).toBe(200)
    expect(res.body.data.event.type).toBe('effect')
    expect(res.body.data.event.kind).toBe('buff')
    expect(res.body.data.pet.effects.length).toBe(1)
    expect(res.body.data.pet.effects[0].name).toBe('测试增益')
  })

  it('问答事件：答对得增益；同一问答不能重复作答', async () => {
    const admin = await getAdmin()
    await call(
      'POST',
      '/admin/pets/config',
      {
        config: {
          randomEvents: {
            chance: 1,
            events: [
              {
                id: 'ev_quiz',
                name: '测试问答',
                kind: 'quiz',
                weight: 1,
                text: '1+1=?',
                options: ['1', '2', '3'],
                answer: 1,
                success: { name: '答对啦', expMul: 1.5, minutes: 60 },
                failure: { name: '答错了', expMul: 0.8, minutes: 60 },
              },
            ],
          },
        },
      },
      admin,
    )
    const a = await registerVerified('事件乙')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.body.data.event.type).toBe('quiz')
    expect(res.body.data.event.options).toEqual(['1', '2', '3'])
    const id = res.body.data.event.id

    const ans = await call('POST', '/pets/quiz-answer', { id, choice: 1 }, a.token)
    expect(ans.status).toBe(200)
    expect(ans.body.data.correct).toBe(true)
    expect(ans.body.data.name).toBe('答对啦')
    expect(ans.body.data.pet.effects.length).toBe(1)

    const again = await call('POST', '/pets/quiz-answer', { id, choice: 0 }, a.token)
    expect(again.status).toBe(409)
  })
})

describe('灵宠：清心涤尘丹', () => {
  it('清除减益效果（不改死亡状态、不能复活）', async () => {
    const admin = await getAdmin()
    await call(
      'POST',
      '/admin/pets/config',
      {
        config: {
          randomEvents: {
            chance: 1,
            events: [
              {
                id: 'ev_bad',
                name: '测试减益',
                kind: 'debuff',
                weight: 1,
                text: '测试',
                options: [],
                answer: 0,
                outcome: { name: '测试心魔', expMul: 0.8, minutes: 60 },
              },
            ],
          },
        },
      },
      admin,
    )
    const a = await registerVerified('清心甲')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(res.body.data.pet.effects[0].kind).toBe('debuff')

    await setPoints(a.id, 1000)
    const bought = await call('POST', '/pets/shop/buy', { itemId: 'cleanse_pill' }, a.token)
    expect(bought.status).toBe(200)
    expect(bought.body.data.spent).toBe(800)

    const used = await call('POST', `/pets/${pet.id}/use`, { itemId: 'cleanse_pill' }, a.token)
    expect(used.status).toBe(200)
    expect(used.body.data.pet.effects.length).toBe(0)
    expect(used.body.data.pet.status).toBe('alive')
  })
})

describe('灵宠：抽卡保底', () => {
  it('累计抽数达到阈值：可领随机保底 / 自选保底，领取后次数扣减', async () => {
    const admin = await getAdmin()
    const created = await call(
      'POST',
      '/admin/pet-species',
      { name: '保底神兽', rarity: 'collection' },
      admin,
    )
    const sp = created.body.data.species
    const cfg = await call(
      'POST',
      '/admin/pets/config',
      {
        config: {
          pity: {
            enabled: true,
            randomEvery: 2,
            randomRarity: 'collection',
            randomSpeciesIds: [sp.id],
            selectEvery: 3,
            selectRarity: 'collection',
            selectSpeciesIds: [sp.id],
          },
        },
      },
      admin,
    )
    expect(cfg.status).toBe(200)

    const addDraws = async (userId: string, n: number) => {
      for (let i = 0; i < n; i += 1) {
        await env.db
          .prepare(
            "INSERT INTO pet_draws (id, user_id, batch_id, kind, rarity, cost, created_at) VALUES (?, ?, NULL, 'single', NULL, 0, ?)",
          )
          .bind(`drawtest-${userId}-${i}`, userId, new Date().toISOString())
          .run()
      }
    }

    const a = await registerVerified('保底甲')
    await addDraws(a.id, 3)
    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pity.totalDraws).toBe(3)
    // 随机保底到达阈值自动发到小窝，不再需要手动领取
    expect(me.body.data.pity.autoGranted.length).toBe(1)
    expect(me.body.data.pity.autoGranted[0].species.id).toBe(sp.id)
    expect(me.body.data.pets.some((p: any) => p.species.id === sp.id)).toBe(true)
    expect(me.body.data.pity.random.available).toBe(0)
    expect(me.body.data.pity.select.available).toBe(1)
    expect(me.body.data.pity.selectPool.some((x: any) => x.id === sp.id)).toBe(true)

    const randomAgain = await call('POST', '/pets/pity/claim-random', {}, a.token)
    expect(randomAgain.status).toBe(400)

    // 把随机阈值调大，避免乙的随机保底自动发出来占掉小窝（只测自选）
    await call('POST', '/admin/pets/config', { config: { pity: { randomEvery: 999 } } }, admin)
    const b = await registerVerified('保底乙')
    await addDraws(b.id, 3)
    const selClaim = await call('POST', '/pets/pity/claim-select', { speciesId: sp.id }, b.token)
    expect(selClaim.status).toBe(200)
    expect(selClaim.body.data.pet.species.id).toBe(sp.id)
    expect(selClaim.body.data.pity.select.available).toBe(0)

    const selAgain = await call('POST', '/pets/pity/claim-select', { speciesId: sp.id }, b.token)
    expect(selAgain.status).toBe(400)
  })
})

describe('灵宠：保底累计清零', () => {
  it('历史抽卡不算、已领状态清空；重置后新抽卡从 0 重新累计', async () => {
    const a = await registerVerified('清零甲')
    const addDraw = (iso: string) =>
      env.db
        .prepare(
          "INSERT INTO pet_draws (id, user_id, batch_id, kind, rarity, cost, created_at) VALUES (?, ?, NULL, 'single', NULL, 0, ?)",
        )
        .bind(`reset-${Math.random().toString(36).slice(2)}`, a.id, iso)
        .run()

    // 重置前的老抽卡（beforeEach 的 ensureSchema 已设了现在的计数起点）
    await addDraw(new Date(Date.now() - 60_000).toISOString())
    let me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pity.totalDraws).toBe(0)

    // 计入新抽卡
    await new Promise((r) => setTimeout(r, 20))
    await addDraw(new Date().toISOString())
    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pity.totalDraws).toBe(1)

    // 再触发一次重置：已领状态清空，累计归 0
    await env.db
      .prepare("INSERT OR REPLACE INTO pet_pity_state (user_id, random_claimed, select_claimed, updated_at) VALUES (?, 1, 1, ?)")
      .bind(a.id, new Date().toISOString())
      .run()
    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_pity_count_reset_v1'").run()
    await new Promise((r) => setTimeout(r, 20))
    await ensurePetPityCountReset(env.db)

    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pity.totalDraws).toBe(0)
    expect(me.body.data.pity.random.claimed).toBe(0)
    expect(me.body.data.pity.select.claimed).toBe(0)

    // 重置之后的新抽卡才从 0 重新累计
    await new Promise((r) => setTimeout(r, 20))
    await addDraw(new Date().toISOString())
    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pity.totalDraws).toBe(1)
  })
})

describe('灵宠：随机事件防重复', () => {
  it('同一灵宠 12h 内不重复触发同一事件；其它事件仍可出', async () => {
    const admin = await getAdmin()
    await call(
      'POST',
      '/admin/pets/config',
      {
        config: {
          randomEvents: {
            chance: 1,
            cooldownMinutes: 720,
            events: [
              {
                id: 'ev_buff_cd',
                name: '冷却测试',
                kind: 'buff',
                weight: 1,
                text: '测试',
                options: [],
                answer: 0,
                outcome: { name: '冷却测试', expMul: 1.2, minutes: 60 },
              },
            ],
          },
        },
      },
      admin,
    )
    const a = await registerVerified('冷却甲')
    const pet = await claimStarter(a.token)

    const first = await call('POST', `/pets/${pet.id}/action`, { kind: 'meditate' }, a.token)
    expect(first.status).toBe(200)
    expect(first.body.data.event?.type).toBe('effect')

    const second = await call('POST', `/pets/${pet.id}/action`, { kind: 'train' }, a.token)
    expect(second.status).toBe(200)
    expect(second.body.data.event).toBeNull()
  })
})

const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('管理员：管理他人灵宠（复活 / 放生）', () => {
  it('管理员可复活他人的死亡灵宠并放生；普通用户不能放生', async () => {
    const a = await registerVerified('管理甲')
    const pet = await claimStarter(a.token)
    const admin = await getAdmin()

    await call('POST', `/admin/pets/${pet.id}`, { status: 'dead' }, admin)
    let me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pets.find((p: any) => p.id === pet.id).status).toBe('dead')

    const revived = await call('POST', `/admin/pets/${pet.id}`, { status: 'alive' }, admin)
    expect(revived.status).toBe(200)
    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pets.find((p: any) => p.id === pet.id).status).toBe('alive')

    const denied = await call('DELETE', `/admin/pets/${pet.id}`, {}, a.token)
    expect(denied.status).toBe(403)

    const released = await call('DELETE', `/admin/pets/${pet.id}`, {}, admin)
    expect(released.status).toBe(200)
    expect(released.body.data.released).toBe(true)
    me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pets.some((p: any) => p.id === pet.id)).toBe(false)
  })
})

describe('灵宠：管理员授权提交新品种', () => {
  it('授权后上传图片+资料制作新图鉴品种，进入抽卡池；撤销后不能提交', async () => {
    const admin = await getAdmin()
    const a = await registerVerified('投稿甲')
    const before = await call('GET', '/pets/species-submit', undefined, a.token)
    expect(before.body.data.canSubmit).toBe(false)

    const denied = await call('POST', '/admin/pet-species-grants', { userId: a.id }, a.token)
    expect(denied.status).toBe(403)

    const granted = await call(
      'POST',
      '/admin/pet-species-grants',
      { userId: a.id, note: '活动投稿' },
      admin,
    )
    expect(granted.status).toBe(200)
    const gid = granted.body.data.grant.id

    const info = await call('GET', '/pets/species-submit', undefined, a.token)
    expect(info.body.data.canSubmit).toBe(true)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.addGrantCount).toBe(1)

    const payload = {
      name: '云霓灵鹿',
      description: '投稿测试品种',
      rarity: 'collection',
      gender: 'female',
      baseLevel: 30,
      image: { mime: 'image/png', content: TINY_PNG, name: 'y.png' },
    }
    const submitted = await call('POST', '/pets/species-submit', payload, a.token)
    expect(submitted.status).toBe(200)
    const sp = submitted.body.data.species
    expect(sp.name).toBe('云霓灵鹿')
    expect(sp.rarity).toBe('collection')
    expect(sp.gender).toBe('female')
    expect(sp.baseLevel).toBe(30)
    expect(sp.imageUrl).toBeTruthy()

    const info2 = await call('GET', '/pets/species-submit', undefined, a.token)
    expect(info2.body.data.submissions.length).toBe(1)

    const codex = await call('GET', '/pets/codex')
    expect(codex.body.data.items.some((it: any) => it.id === sp.id)).toBe(true)

    // 抽卡池：把概率设为 100% collection，另一个账号领首只应抽到这个新品种
    await call(
      'POST',
      '/admin/pets/config',
      { config: { gacha: { rates: { common: 0, rare: 0, epic: 0, legend: 0, collection: 1 } } } },
      admin,
    )
    const b = await registerVerified('抽中甲')
    const petB = await claimStarter(b.token)
    expect(petB.species.id).toBe(sp.id)
    expect(petB.gender).toBe('female')
    expect(petB.level).toBeGreaterThanOrEqual(30)

    await call('DELETE', `/admin/pet-species-grants/${gid}`, {}, admin)
    const after = await call(
      'POST',
      '/pets/species-submit',
      { ...payload, name: '再试兽' },
      a.token,
    )
    expect(after.status).toBe(403)
    const info3 = await call('GET', '/pets/species-submit', undefined, a.token)
    expect(info3.body.data.canSubmit).toBe(false)
  })
})

describe('灵宠：同周重新发放天榜称号', () => {
  it('按新榜单重发：旧称号/展示/铭牌被清掉，新称号按新名次发', async () => {
    const a = await registerVerified('重发甲')
    const pa = await claimStarter(a.token)
    await patchPet(pa.id, { power: 1000 })
    const b = await registerVerified('重发乙')
    const pb = await claimStarter(b.token)
    await patchPet(pb.id, { power: 500 })
    const c = await registerVerified('重发丙')
    const pc = await claimStarter(c.token)
    await patchPet(pc.id, { power: 300 })

    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_weekly_settle'").run()
    await ensurePetWeeklyTitles(env.db)

    // 首轮：甲=破晓、乙=守夜、丙=回声
    let meA = await call('GET', '/auth/me', undefined, a.token)
    expect(meA.body.data.user.titles).toContain('天榜·破晓执炬')
    const marker = await env.db
      .prepare("SELECT value FROM settings WHERE key = 'pet_weekly_settle'")
      .first<{ value: string }>()
    expect(marker?.value).toContain('|v2')

    // 改变战力：丙第一、乙第二、甲第三
    await patchPet(pa.id, { power: 100 })
    await patchPet(pc.id, { power: 2000 })

    // 模拟上一版口径的标记 → 触发本周重新结算
    await env.db
      .prepare("UPDATE settings SET value = ? WHERE key = 'pet_weekly_settle'")
      .bind((marker?.value ?? '').split('|')[0])
      .run()
    await ensurePetWeeklyTitles(env.db)

    const rows = await env.db
      .prepare('SELECT user_id, rank, title FROM pet_weekly_titles ORDER BY rank')
      .all<{ user_id: string; rank: number; title: string }>()
    expect(rows.length).toBe(3)
    expect(rows[0].user_id).toBe(c.id)
    expect(rows[0].title).toBe('天榜·破晓执炬')
    expect(rows[1].user_id).toBe(b.id)
    expect(rows[2].user_id).toBe(a.id)
    expect(rows[2].title).toBe('天榜·回声之刃')

    meA = await call('GET', '/auth/me', undefined, a.token)
    expect(meA.body.data.user.titles).not.toContain('天榜·破晓执炬')
    expect(meA.body.data.user.titles).toContain('天榜·回声之刃')
    expect(meA.body.data.user.shownTitles).not.toContain('天榜·破晓执炬')
    expect(meA.body.data.user.titleStyles['天榜·破晓执炬']).toBeUndefined()
    expect(meA.body.data.user.titleStyles['天榜·回声之刃']).toBe('tianbang3')
  })
})

describe('灵宠：战力榜每人只取最强的一只', () => {
  it('同账号多只灵宠只取最强；周结算也按此口径（不跳名次）', async () => {
    const a = await registerVerified('最强甲')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 2000)
    await call('POST', '/pets/slots/unlock', {}, a.token)
    await call('POST', '/pets/slots/unlock', {}, a.token)
    await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    const meA = await call('GET', '/pets/me', undefined, a.token)
    const pets = meA.body.data.pets
    expect(pets.length).toBe(2)
    await patchPet(pets[0].id, { power: 10000 })
    await patchPet(pets[1].id, { power: 100 })

    const b = await registerVerified('最强乙')
    const pb = await claimStarter(b.token)
    await patchPet(pb.id, { power: 500 })

    const board = await call('GET', '/pets/leaderboard?scope=power')
    const items = board.body.data.items
    expect(items.length).toBe(2)
    expect(items[0].owner.name).toBe('最强甲')
    expect(items[0].power).toBe(10000)
    expect(items[1].owner.name).toBe('最强乙')
    expect(items.some((x: any) => x.power === 100)).toBe(false)

    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_weekly_settle'").run()
    await ensurePetWeeklyTitles(env.db)
    const rows = await env.db
      .prepare('SELECT rank, user_id, title FROM pet_weekly_titles ORDER BY rank')
      .all<{ rank: number; user_id: string; title: string }>()
    expect(rows.length).toBe(2)
    expect(rows[0].user_id).toBe(a.id)
    expect(rows[0].title).toBe('天榜·破晓执炬')
    expect(rows[1].user_id).toBe(b.id)
    expect(rows[1].title).toBe('天榜·守夜星辰')
  })
})

describe('灵宠：品种性别设定', () => {
  it('品种设了性别，抽取就固定；改中性跟着变；留空=随机', async () => {
    const admin = await getAdmin()
    const created = await call(
      'POST',
      '/admin/pet-species',
      { name: '定性别兽', gender: 'female' },
      admin,
    )
    expect(created.status).toBe(200)
    const sp = created.body.data.species
    expect(sp.gender).toBe('female')

    const a = await registerVerified('性别甲')
    const pa = await claimStarter(a.token)
    expect(pa.species.id).toBe(sp.id)
    expect(pa.gender).toBe('female')

    const upd = await call(
      'POST',
      '/admin/pet-species',
      { id: sp.id, name: sp.name, gender: 'neutral' },
      admin,
    )
    expect(upd.status).toBe(200)
    expect(upd.body.data.species.gender).toBe('neutral')

    const b = await registerVerified('性别乙')
    const pb = await claimStarter(b.token)
    expect(pb.species.id).toBe(sp.id)
    expect(pb.gender).toBe('neutral')

    const cleared = await call(
      'POST',
      '/admin/pet-species',
      { id: sp.id, name: sp.name, gender: '' },
      admin,
    )
    expect(cleared.status).toBe(200)
    expect(cleared.body.data.species.gender).toBeNull()

    const bad = await call(
      'POST',
      '/admin/pet-species',
      { id: sp.id, name: sp.name, gender: 'xxx' },
      admin,
    )
    expect(bad.status).toBe(400)
  })
})

describe('灵宠：图鉴', () => {
  it('返回全部品种，并带当前账号的已收集标记与进度', async () => {
    const admin = await getAdmin()
    const created = await call(
      'POST',
      '/admin/pet-species',
      { name: '图鉴兽', description: '图鉴测试品种', rarity: 'rare' },
      admin,
    )
    expect(created.status).toBe(200)
    const sp = created.body.data.species

    const a = await registerVerified('图鉴甲')
    const pet = await claimStarter(a.token)
    await patchPet(pet.id, { species_id: sp.id })

    const codex = await call('GET', '/pets/codex', undefined, a.token)
    expect(codex.status).toBe(200)
    expect(codex.body.data.total).toBeGreaterThanOrEqual(1)
    const item = codex.body.data.items.find((x: any) => x.id === sp.id)
    expect(item.name).toBe('图鉴兽')
    expect(item.description).toBe('图鉴测试品种')
    expect(item.owned).toBe(true)
    expect(item.ownedCount).toBe(1)
    expect(codex.body.data.collected).toBeGreaterThanOrEqual(1)

    const anon = await call('GET', '/pets/codex')
    expect(anon.body.data.items.find((x: any) => x.id === sp.id).owned).toBe(false)
  })
})

describe('灵宠：个人战力总榜', () => {
  it('个人总榜按账号全部灵宠战力和排序：多只求和，取前 20', async () => {
    const a = await registerVerified('总榜甲')
    await claimStarter(a.token)
    await openRoom(a)
    await setPoints(a.id, 2000)
    await call('POST', '/pets/slots/unlock', {}, a.token)
    await call('POST', '/pets/slots/unlock', {}, a.token)
    await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    await call('POST', '/pets/draw', { mode: 'single' }, a.token)
    const meA = await call('GET', '/pets/me', undefined, a.token)
    const pets = meA.body.data.pets
    expect(pets.length).toBe(3)
    await patchPet(pets[0].id, { power: 100 })
    await patchPet(pets[1].id, { power: 200 })
    await patchPet(pets[2].id, { power: 300 })

    const b = await registerVerified('总榜乙')
    const pb = await claimStarter(b.token)
    await patchPet(pb.id, { power: 700 })

    const board = await call('GET', '/pets/leaderboard?scope=personal')
    expect(board.status).toBe(200)
    const items = board.body.data.items
    expect(items.length).toBe(2)
    expect(items[0].owner.name).toBe('总榜乙')
    expect(items[0].power).toBe(700)
    expect(items[0].petCount).toBe(1)
    expect(items[1].owner.name).toBe('总榜甲')
    expect(items[1].power).toBe(600)
    expect(items[1].petCount).toBe(3)
  })
})

describe('灵宠：升级成长率提高与已有灵宠补差', () => {
  it('默认成长率 0.03；旧 0.002 配置迁移给 13 级灵宠补等级成长差并重算战力', async () => {
    expect(DEFAULT_PET_CONFIG.level.growthRate).toBe(0.03)

    const a = await registerVerified('成长甲')
    const pet = await claimStarter(a.token)
    const admin = await getAdmin()
    await call('POST', '/admin/pets/config', { config: { level: { growthRate: 0.002 } } }, admin)

    await patchPet(pet.id, {
      level: 13,
      atk: 1000,
      def: 1000,
      hp: 1000,
      intel: 1000,
      base_atk: 1000,
      base_def: 1000,
      base_hp: 1000,
      base_intel: 1000,
    })
    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_growth_rebalance_v2'").run()
    await ensurePetGrowthRebalance(env.db)

    let delta = 0
    for (let l = 1; l < 13; l += 1) {
      delta += Math.round(1000 * 0.03 * (1 + l / 100)) - Math.round(1000 * 0.002 * (1 + l / 100))
    }
    expect(delta).toBeGreaterThan(0)
    const row = await env.db
      .prepare('SELECT atk, def, hp, intel, power FROM pets WHERE id = ?')
      .bind(pet.id)
      .first<{ atk: number; def: number; hp: number; intel: number; power: number }>()
    expect(row?.atk).toBe(1000 + delta)
    expect(row?.hp).toBe(1000 + delta)
    expect(row?.power).toBe(powerOf({ atk: 1000 + delta, def: 1000 + delta, hp: 1000 + delta, intel: 1000 + delta }, DEFAULT_PET_CONFIG))

    const cfg = await call('GET', '/admin/pets/config', undefined, admin)
    expect(cfg.body.data.config.level.growthRate).toBe(0.03)
  })
})

describe('灵宠：每周天榜称号', () => {
  it('结算前 20：1/2/3 名各有称号，4-20 同名；7 天有效并写入称号/铭牌', async () => {
    const names = ['周榜甲', '周榜乙', '周榜丙', '周榜丁']
    const pows = [500000, 400000, 300000, 200000]
    const accts = []
    for (let i = 0; i < names.length; i += 1) {
      const a = await registerVerified(names[i])
      const pet = await claimStarter(a.token)
      await patchPet(pet.id, { power: pows[i] })
      accts.push({ a, pet })
    }

    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_weekly_settle'").run()
    await ensurePetWeeklyTitles(env.db)

    const rows = await env.db
      .prepare('SELECT * FROM pet_weekly_titles ORDER BY rank')
      .all<{ rank: number; user_id: string; title: string; style: string; expires_at: string }>()
    expect(rows.length).toBe(4)
    expect(rows[0].title).toBe('天榜·破晓执炬')
    expect(rows[1].title).toBe('天榜·守夜星辰')
    expect(rows[2].title).toBe('天榜·回声之刃')
    expect(rows[3].title).toBe('天榜·微光同行')
    expect(rows[0].style).toBe('tianbang1')
    expect(rows[3].style).toBe('tianbang4')

    const urow = await env.db
      .prepare('SELECT titles, shown_titles, title_styles, title_expires FROM users WHERE id = ?')
      .bind(accts[0].a.id)
      .first<{ titles: string; shown_titles: string; title_styles: string; title_expires: string }>()
    expect(JSON.parse(urow!.titles)).toContain('天榜·破晓执炬')
    expect(JSON.parse(urow!.title_styles)['天榜·破晓执炬']).toBe('tianbang1')
    const exp = new Date(JSON.parse(urow!.title_expires)['天榜·破晓执炬']).getTime()
    expect(exp).toBeGreaterThan(Date.now())
    expect(exp - Date.now()).toBeLessThanOrEqual(7 * 24 * 3600_000)

    const board = await call('GET', '/pets/leaderboard?scope=power')
    expect(board.body.data.items[0].weeklyTitle.title).toBe('天榜·破晓执炬')
    expect(board.body.data.items[3].weeklyTitle.title).toBe('天榜·微光同行')
  })

  it('称号过期后：/auth/me 的 titles 与 shownTitles 都不再包含它', async () => {
    const a = await registerVerified('过期甲')
    const pet = await claimStarter(a.token)
    await patchPet(pet.id, { power: 888888 })
    await env.db.prepare("DELETE FROM settings WHERE key = 'pet_weekly_settle'").run()
    await ensurePetWeeklyTitles(env.db)

    const me1 = await call('GET', '/auth/me', undefined, a.token)
    expect(me1.body.data.user.titles).toContain('天榜·破晓执炬')
    expect(me1.body.data.user.shownTitles).toContain('天榜·破晓执炬')
    // 服务端 BADGE_STYLES 白名单也要认识 tianbang 样式，否则会被 parseTitleStyles 滤掉 → 回退身份默认铭牌
    expect(me1.body.data.user.titleStyles['天榜·破晓执炬']).toBe('tianbang1')

    const u = await env.db
      .prepare('SELECT title_expires FROM users WHERE id = ?')
      .bind(a.id)
      .first<{ title_expires: string }>()
    const exp = JSON.parse(u!.title_expires)
    exp['天榜·破晓执炬'] = new Date(Date.now() - 1000).toISOString()
    await env.db
      .prepare('UPDATE users SET title_expires = ? WHERE id = ?')
      .bind(JSON.stringify(exp), a.id)
      .run()

    const me2 = await call('GET', '/auth/me', undefined, a.token)
    expect(me2.body.data.user.titles).not.toContain('天榜·破晓执炬')
    expect(me2.body.data.user.shownTitles).not.toContain('天榜·破晓执炬')
  })
})

describe('灵宠：封神榜按战力排序', () => {
  it('封神榜不是按时间，而是按战力从高到低', async () => {
    const a = await registerVerified('封神甲')
    const b = await registerVerified('封神乙')
    const pa = await claimStarter(a.token)
    const pb = await claimStarter(b.token)
    const admin = await getAdmin()

    // 先封一个弱的
    await call(
      'POST',
      `/admin/pets/${pa.id}`,
      { rarity: 'legend', level: 1000, atk: 300, def: 300, hp: 4000, intel: 200, deified: true },
      admin,
    )
    // 后封一个强的
    await call(
      'POST',
      `/admin/pets/${pb.id}`,
      { rarity: 'legend', level: 1000, atk: 500, def: 500, hp: 6000, intel: 400, deified: true },
      admin,
    )

    const board = await call('GET', '/pets/leaderboard?scope=deify')
    expect(board.status).toBe(200)
    const items = board.body.data.items
    expect(items.length).toBe(2)
    expect(items[0].id).toBe(pb.id)
    expect(items[0].power).toBeGreaterThanOrEqual(items[1].power)
  })
})

describe('灵宠：管理员全服发放', () => {
  it('全服发普通积分：每个人都到账，并留下发放记录', async () => {
    const a = await registerVerified('发放甲')
    const admin = await getAdmin()
    const before = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    const users = await env.db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()

    const res = await call('POST', '/admin/grants', { asset: 'points', amount: 50, scope: 'all' }, admin)
    expect(res.status).toBe(200)
    expect(res.body.data.recipients).toBe(Number(users?.n))

    const after = await env.db
      .prepare('SELECT points FROM user_stats WHERE user_id = ?')
      .bind(a.id)
      .first<{ points: number }>()
    expect(Number(after?.points) - Number(before?.points ?? 0)).toBe(50)

    const list = await call('GET', '/admin/grants', undefined, admin)
    expect(list.status).toBe(200)
    expect(list.body.data.items[0].asset).toBe('points')
    expect(list.body.data.items[0].amount).toBe(50)
    expect(list.body.data.items[0].recipients).toBe(Number(users?.n))
  })

  it('scope=verified 只给认证成员发（未认证访客不变）', async () => {
    const member = await registerVerified('发放乙')
    const visitor = await registerVisitor('发放丙')
    const admin = await getAdmin()

    const res = await call(
      'POST',
      '/admin/grants',
      { asset: 'member_points', amount: 20, scope: 'verified' },
      admin,
    )
    expect(res.status).toBe(200)

    const m = await env.db
      .prepare('SELECT member_points FROM user_stats WHERE user_id = ?')
      .bind(member.id)
      .first<{ member_points: number }>()
    const v = await env.db
      .prepare('SELECT member_points FROM user_stats WHERE user_id = ?')
      .bind(visitor.id)
      .first<{ member_points: number }>()
    expect(Number(m?.member_points)).toBeGreaterThanOrEqual(20)
    expect(Number(v?.member_points ?? 0)).toBe(0)
  })

  it('可以全服发商城商品（每人一份进入“我的物品”）', async () => {
    const a = await registerVerified('发放丁')
    const admin = await getAdmin()
    const product = await env.db
      .prepare('SELECT id, title FROM products LIMIT 1')
      .first<{ id: string; title: string }>()
    expect(product).toBeTruthy()

    const before = await env.db
      .prepare('SELECT COUNT(*) AS n FROM purchases WHERE user_id = ?')
      .bind(a.id)
      .first<{ n: number }>()
    const res = await call(
      'POST',
      '/admin/grants',
      { asset: 'product', amount: 1, productId: product!.id, scope: 'verified' },
      admin,
    )
    expect(res.status).toBe(200)
    const after = await env.db
      .prepare('SELECT COUNT(*) AS n FROM purchases WHERE user_id = ?')
      .bind(a.id)
      .first<{ n: number }>()
    expect(Number(after?.n) - Number(before?.n ?? 0)).toBe(1)
  })

  it('参数不对会被拒绝；非管理员不能发', async () => {
    const admin = await getAdmin()
    const a = await registerVerified('发放戊')

    expect((await call('POST', '/admin/grants', { asset: 'nope', amount: 1 }, admin)).status).toBe(400)
    expect((await call('POST', '/admin/grants', { asset: 'points', amount: 0 }, admin)).status).toBe(400)
    expect(
      (await call('POST', '/admin/grants', { asset: 'product', amount: 1, productId: 'nope' }, admin))
        .status,
    ).toBe(400)

    const denied = await call('POST', '/admin/grants', { asset: 'points', amount: 1 }, a.token)
    expect(denied.status).toBe(403)
    const readDenied = await call('GET', '/admin/grants', undefined, a.token)
    expect(readDenied.status).toBe(403)
  })
})

describe('灵宠：改名受限（改名卡后续再做）', () => {
  it('玩家不能自由改名；接口返回需要改名卡', async () => {
    const a = await registerVerified('改名甲')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/pets/${pet.id}/rename`, { name: '新名字' }, a.token)
    expect(res.status).toBe(400)
    expect(res.body.error).toContain('改名卡')

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.pets[0].name).toBe(pet.name)
  })
})

describe('灵宠：预置品种种子', () => {
  it('400 个预置品种：普通 200 / 稀有 100 / 史诗 60 / 传说 40', () => {
    expect(PET_SPECIES_SEED.length).toBe(400)
    const byRarity: Record<string, number> = {}
    for (const sp of PET_SPECIES_SEED) byRarity[sp.rarity] = (byRarity[sp.rarity] ?? 0) + 1
    expect(byRarity.common).toBe(200)
    expect(byRarity.rare).toBe(100)
    expect(byRarity.epic).toBe(60)
    expect(byRarity.legend).toBe(40)
    // 名字不重名；每个都有图片地址
    expect(new Set(PET_SPECIES_SEED.map((s) => s.name)).size).toBe(400)
    expect(PET_SPECIES_SEED.every((s) => s.imageUrl.startsWith('/pet-art/'))).toBe(true)
    expect(existsSync('public/pet-art/c001.svg')).toBe(true)
    expect(existsSync('public/pet-art/l040.svg')).toBe(true)
  })

  it('新库首次访问会自动种下 400 个品种，抽到的灵宠带同档次品种', async () => {
    const fresh = createNodeDb(':memory:', DatabaseSync as never) as DB
    const oldEnv = env
    env = { db: fresh, adminCode: ADMIN_CODE, disableBootstrapSuper: '1' }
    adminToken = ''
    try {
      expect((await call('GET', '/health')).status).toBe(200)
      const n = await fresh
        .prepare('SELECT COUNT(*) AS n FROM pet_species')
        .first<{ n: number }>()
      expect(Number(n?.n)).toBe(400)

      const a = await registerVerified('种子甲')
      const pet = await claimStarter(a.token)
      expect(pet.species).toBeTruthy()
      expect(pet.species.rarity).toBe(pet.rarity)
      expect(pet.name).toBe(pet.species.name)
    } finally {
      env = oldEnv
      adminToken = ''
    }
  })
})

describe('灵宠：管理员展开调整细节数值', () => {
  it('可以改等级/经验/攻防血智/精力/心情/稀有度/元素/性别/名字，并自动重算战力', async () => {
    const a = await registerVerified('数值甲')
    const pet = await claimStarter(a.token)
    const admin = await getAdmin()

    const res = await call(
      'POST',
      `/admin/pets/${pet.id}`,
      {
        name: '改过的名字',
        level: 20,
        exp: 123,
        atk: 5000,
        def: 4000,
        hp: 60000,
        intel: 3000,
        energy: 50,
        energyMax: 200,
        mood: 'great',
        status: 'alive',
        rarity: 'epic',
        element: 'water',
        gender: 'neutral',
        baseAtk: 100,
        baseDef: 100,
        baseHp: 100,
        baseIntel: 100,
      },
      admin,
    )
    expect(res.status).toBe(200)
    const p = res.body.data.pet
    expect(p.name).toBe('改过的名字')
    expect(p.level).toBe(20)
    expect(p.exp).toBe(123)
    expect(p.atk).toBe(5000)
    expect(p.def).toBe(4000)
    expect(p.hp).toBe(60000)
    expect(p.intel).toBe(3000)
    expect(p.energy).toBe(50)
    expect(p.energyMax).toBe(200)
    expect(p.mood).toBe('great')
    expect(p.rarity).toBe('epic')
    expect(p.element).toBe('water')
    expect(p.gender).toBe('neutral')
    expect(p.power).toBe(Math.round(Math.sqrt(5000 * 4000) * 10 + 60000 * 0.5 + 3000 * 5))
  })

  it('等级超过该稀有度上限会被拒绝；非法稀有度/元素也会被拒绝', async () => {
    const a = await registerVerified('数值乙')
    const pet = await claimStarter(a.token)
    const admin = await getAdmin()
    expect((await call('POST', `/admin/pets/${pet.id}`, { level: 151, rarity: 'common' }, admin)).status).toBe(400)
    expect((await call('POST', `/admin/pets/${pet.id}`, { rarity: 'nope' }, admin)).status).toBe(400)
    expect((await call('POST', `/admin/pets/${pet.id}`, { element: 'nope' }, admin)).status).toBe(400)
    // 普通级的合法值可以改
    expect((await call('POST', `/admin/pets/${pet.id}`, { level: 150, rarity: 'common' }, admin)).status).toBe(200)
  })

  it('非管理员不能改别人的灵宠数值', async () => {
    const a = await registerVerified('数值丙')
    const b = await registerVerified('数值丁')
    const pet = await claimStarter(a.token)
    const res = await call('POST', `/admin/pets/${pet.id}`, { atk: 99999 }, b.token)
    expect(res.status).toBe(403)
  })

  it('可以改品种、封神、展示；展示会清掉同主人其它灵宠的展示', async () => {
    const admin = await getAdmin()
    const spCreated = await call('POST', '/admin/pet-species', { name: '测试兽' }, admin)
    const sp = spCreated.body.data.species

    const a = await registerVerified('数值戊')
    const pet = await claimStarter(a.token)
    const res = await call(
      'POST',
      `/admin/pets/${pet.id}`,
      { speciesId: sp.id, deified: true, shown: true },
      admin,
    )
    expect(res.status).toBe(200)
    expect(res.body.data.pet.species.id).toBe(sp.id)
    expect(res.body.data.pet.deifiedAt).toBeTruthy()
    expect(res.body.data.pet.shown).toBe(true)

    // 取消封神
    const cleared = await call('POST', `/admin/pets/${pet.id}`, { deified: false }, admin)
    expect(cleared.body.data.pet.deifiedAt).toBe(null)
  })

  it('全服灵宠列表返回 total 且支持搜索', async () => {
    const a = await registerVerified('数值己')
    const pet = await claimStarter(a.token)
    const admin = await getAdmin()

    const all = await call('GET', '/admin/pets?limit=20&offset=0', undefined, admin)
    expect(all.status).toBe(200)
    expect(all.body.data.total).toBe(1)
    expect(all.body.data.items.length).toBe(1)

    const found = await call(
      'GET',
      `/admin/pets?q=${encodeURIComponent(pet.name)}`,
      undefined,
      admin,
    )
    expect(found.body.data.total).toBe(1)
    const none = await call('GET', '/admin/pets?q=__no_such__', undefined, admin)
    expect(none.body.data.total).toBe(0)
  })
})

describe('灵宠：管理后台', () => {
  it('普通用户不能改配置；管理员可以改，且其余字段保留', async () => {
    const a = await registerVerified('配置甲')
    const deniedGet = await call('GET', '/admin/pets/config', undefined, a.token)
    expect(deniedGet.status).toBe(403)

    const admin = await getAdmin()
    const got = await call('GET', '/admin/pets/config', undefined, admin)
    expect(got.status).toBe(200)

    const changed = await call(
      'POST',
      '/admin/pets/config',
      { config: { gacha: { singleCost: 33 } } },
      admin,
    )
    expect(changed.status).toBe(200)
    expect(changed.body.data.config.gacha.singleCost).toBe(33)
    expect(changed.body.data.config.gacha.tenCost).toBe(180)
    expect(changed.body.data.config.gacha.rates.common).toBeCloseTo(55 / 110.1, 8)

    const me = await call('GET', '/pets/me', undefined, a.token)
    expect(me.body.data.config.gacha.singleCost).toBe(33)
  })

  it('概率合计不等于 100% 会被拒绝', async () => {
    const admin = await getAdmin()
    const bad = await call(
      'POST',
      '/admin/pets/config',
      { config: { gacha: { rates: { common: 0.9 } } } },
      admin,
    )
    expect(bad.status).toBe(400)
  })
})
