// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'node:module'
import { createNodeDb, type DB } from '../../server/db'
import { handleApi, type Env } from '../../server/app'

const nodeRequire = createRequire(import.meta.url)
const { DatabaseSync } = nodeRequire('node:sqlite') as {
  DatabaseSync: new (path: string) => never
}

const ADMIN_CODE = 'TEST-ADMIN-CODE'

let env: Env

beforeEach(() => {
  env = {
    db: createNodeDb(':memory:', DatabaseSync as never) as DB,
    adminCode: ADMIN_CODE,
    disableBootstrapSuper: '1',
  }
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

async function bootstrapAdmin(): Promise<string> {
  const res = await call('POST', '/auth/activate-admin', {
    code: ADMIN_CODE,
    name: '导演',
    password: 'abc123',
  })
  expect(res.status).toBe(200)
  return res.body.data.token
}

async function makeKey(token: string): Promise<string> {
  const res = await call('POST', '/admin/keys', { kind: 'member', count: 1, expiresInDays: 30 }, token)
  expect(res.status).toBe(200)
  return res.body.data.keys[0]
}

async function registerVerified(name: string, acceptAgreements = true): Promise<string> {
  const admin = await bootstrapAdminOnce()
  const key = await makeKey(admin)
  const res = await call('POST', '/auth/register', { name, password: 'abc123', key })
  expect(res.status).toBe(200)
  const token = res.body.data.token
  if (acceptAgreements) {
    const accepted = await call(
      'POST',
      '/me/agreements',
      { agreements: ['bookshelf_author', 'privacy'] },
      token,
    )
    expect(accepted.status).toBe(200)
  }
  return token
}

async function registerVisitor(name: string): Promise<string> {
  const res = await call('POST', '/auth/register', { name, password: 'abc123' })
  expect(res.status).toBe(200)
  return res.body.data.token
}

// 同一个测试里经常要「管理员 + 两个认证用户」，管理员只建一次
let adminTokenCache = ''
async function bootstrapAdminOnce(): Promise<string> {
  if (!adminTokenCache) adminTokenCache = await bootstrapAdmin()
  return adminTokenCache
}

beforeEach(() => {
  adminTokenCache = ''
})

async function createNovel(
  token: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const res = await call(
    'POST',
    '/novels',
    {
      title: '测试小说',
      intro: '一个测试用的故事。',
      tags: ['校园', '日常'],
      ...extra,
    },
    token,
  )
  expect(res.status).toBe(200)
  return res.body.data.id
}

async function addChapter(token: string, novelId: string, title: string, content: string) {
  const res = await call('POST', `/novels/${novelId}/chapters`, { title, content }, token)
  expect(res.status).toBe(200)
  return res.body.data as { id: string; sort: number }
}

async function publishNow(token: string, novelId: string): Promise<void> {
  const res = await call('POST', `/novels/${novelId}/submit`, {}, token)
  expect(res.status).toBe(200)
}

describe('书架 · 创作权限', () => {
  it('未登录不能创建作品', async () => {
    const res = await call('POST', '/novels', { title: '无名' })
    expect(res.status).toBe(401)
  })

  it('普通访客不能创作，密钥注册用户可以', async () => {
    const visitor = await registerVisitor('路人甲')
    const denied = await call('POST', '/novels', { title: '无名' }, visitor)
    expect(denied.status).toBe(403)

    const writer = await registerVerified('作者甲')
    const created = await call('POST', '/novels', { title: '第一本' }, writer)
    expect(created.status).toBe(200)
    expect(created.body.data.id).toBeTruthy()
  })

  it('书名和简介有长度限制', async () => {
    const writer = await registerVerified('作者甲')
    const longTitle = await call('POST', '/novels', { title: '书'.repeat(41) }, writer)
    expect(longTitle.status).toBe(400)
    const longIntro = await call(
      'POST',
      '/novels',
      { title: '正常书名', intro: '字'.repeat(1001) },
      writer,
    )
    expect(longIntro.status).toBe(400)
  })
})

describe('书架 · 自定义封面', () => {
  it('作者可以上传、读取和删除封面', async () => {
    const writer = await registerVerified('封面作者')
    const novelId = await createNovel(writer)
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII='

    const uploaded = await call(
      'POST',
      `/novels/${novelId}/cover`,
      { name: 'cover.png', mime: 'image/png', content: png },
      writer,
    )
    expect(uploaded.status).toBe(200)
    expect(uploaded.body.data.hasCover).toBe(true)

    const detail = await call('GET', `/novels/${novelId}`, undefined, writer)
    expect(detail.status).toBe(200)
    expect(detail.body.data.novel.hasCover).toBe(true)
    expect(detail.body.data.novel.coverVersion).toBeTruthy()

    const image = await handleApi(
      new Request(`http://localhost/api/novel-covers/${novelId}`),
      env,
    )
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/png')

    const removed = await call(
      'DELETE',
      `/novels/${novelId}/cover`,
      undefined,
      writer,
    )
    expect(removed.status).toBe(200)
    expect(removed.body.data.hasCover).toBe(false)
    expect(
      (await handleApi(new Request(`http://localhost/api/novel-covers/${novelId}`), env)).status,
    ).toBe(404)
  })

  it('别人不能改封面', async () => {
    const writer = await registerVerified('封面作者')
    const other = await registerVerified('另一个人')
    const novelId = await createNovel(writer)
    const res = await call(
      'POST',
      `/novels/${novelId}/cover`,
      { name: 'x.png', mime: 'image/png', content: 'aGVsbG8=' },
      other,
    )
    expect(res.status).toBe(403)
  })
})

describe('书架 · 发布与阅读', () => {
  it('关闭审核时整本发布，公开作品游客可读', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    await call('POST', '/admin/settings', { novelModeration: 'off' }, admin)

    const novelId = await createNovel(writer, { title: '夏日来信' })
    const chapter = await addChapter(writer, novelId, '第一章', '这是正文。')
    await publishNow(writer, novelId)

    const list = await call('GET', '/novels')
    expect(list.status).toBe(200)
    const item = list.body.data.novels.find((n: any) => n.id === novelId)
    expect(item.title).toBe('夏日来信')
    expect(item.chapterCount).toBe(1)
    expect(item.wordCount).toBe(5)

    const detail = await call('GET', `/novels/${novelId}`)
    expect(detail.status).toBe(200)
    expect(detail.body.data.novel.status).toBe('published')
    expect(detail.body.data.chapters).toHaveLength(1)

    const one = await call('GET', `/novels/${novelId}/chapters/${chapter.id}`)
    expect(one.status).toBe(200)
    expect(one.body.data.chapter.content).toBe('这是正文。')
    expect(one.body.data.nextId).toBeNull()
    expect(one.body.data.prevId).toBeNull()
  })

  it('草稿和未审核作品不出现在公开列表，作者自己能看到', async () => {
    const writer = await registerVerified('作者甲')
    const novelId = await createNovel(writer)

    const list = await call('GET', '/novels')
    expect(list.body.data.novels).toHaveLength(0)

    const detail = await call('GET', `/novels/${novelId}`)
    expect(detail.status).toBe(404)

    const mine = await call('GET', `/novels/${novelId}`, undefined, writer)
    expect(mine.status).toBe(200)
    expect(mine.body.data.novel.status).toBe('draft')
    expect(mine.body.data.owner).toBe(true)
  })

  it('verified 作品只对认证用户开放', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    const visitor = await registerVisitor('路人甲')
    const otherWriter = await registerVerified('作者乙')
    await call('POST', '/admin/settings', { novelModeration: 'off' }, admin)

    const novelId = await createNovel(writer, { visibility: 'verified' })
    await addChapter(writer, novelId, '第一章', '加密正文')
    await publishNow(writer, novelId)

    const anon = await call('GET', `/novels/${novelId}`)
    expect(anon.status).toBe(401)
    const guest = await call('GET', `/novels/${novelId}`, undefined, visitor)
    expect(guest.status).toBe(403)
    const member = await call('GET', `/novels/${novelId}`, undefined, otherWriter)
    expect(member.status).toBe(200)

    const anonList = await call('GET', '/novels')
    expect(anonList.body.data.novels).toHaveLength(0)
    const memberList = await call('GET', '/novels', undefined, otherWriter)
    expect(memberList.body.data.novels).toHaveLength(1)
  })
})

describe('书架 · 互动', () => {
  it('点赞、收藏、评论、进度都能用，并且可以取消', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    const reader = await registerVerified('读者乙')
    await call('POST', '/admin/settings', { novelModeration: 'off' }, admin)

    const novelId = await createNovel(writer)
    const chapter = await addChapter(writer, novelId, '第一章', '正文内容')
    await publishNow(writer, novelId)

    const like = await call('POST', `/novels/${novelId}/like`, {}, reader)
    expect(like.body.data).toEqual({ liked: true, likes: 1 })
    const unlike = await call('POST', `/novels/${novelId}/like`, {}, reader)
    expect(unlike.body.data).toEqual({ liked: false, likes: 0 })

    const fav = await call('POST', `/novels/${novelId}/favorite`, {}, reader)
    expect(fav.body.data).toEqual({ favorited: true, favorites: 1 })
    const favorites = await call('GET', '/me/novels/favorites', undefined, reader)
    expect(favorites.body.data.novels).toHaveLength(1)
    expect(favorites.body.data.novels[0].id).toBe(novelId)

    const progress = await call(
      'POST',
      `/novels/${novelId}/progress`,
      { chapterId: chapter.id, percent: 42 },
      reader,
    )
    expect(progress.status).toBe(200)
    expect(progress.body.data.percent).toBe(42)
    const continues = await call('GET', '/me/novels/progress', undefined, reader)
    expect(continues.body.data.items).toHaveLength(1)
    expect(continues.body.data.items[0].chapterId).toBe(chapter.id)
    expect(continues.body.data.items[0].percent).toBe(42)

    const comment = await call(
      'POST',
      `/novels/${novelId}/chapters/${chapter.id}/comments`,
      { body: '好看' },
      reader,
    )
    expect(comment.status).toBe(200)
    const comments = await call('GET', `/novels/${novelId}/chapters/${chapter.id}/comments`)
    expect(comments.body.data.comments).toHaveLength(1)
    expect(comments.body.data.comments[0].body).toBe('好看')
    expect(comments.body.data.comments[0].author).toBe('读者乙')
  })

  it('普通访客不能点赞、收藏、评论和同步进度', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    const visitor = await registerVisitor('路人甲')
    await call('POST', '/admin/settings', { novelModeration: 'off' }, admin)
    const novelId = await createNovel(writer)
    const chapter = await addChapter(writer, novelId, '第一章', '正文')
    await publishNow(writer, novelId)

    expect((await call('POST', `/novels/${novelId}/like`, {}, visitor)).status).toBe(403)
    expect((await call('POST', `/novels/${novelId}/favorite`, {}, visitor)).status).toBe(403)
    expect(
      (
        await call(
          'POST',
          `/novels/${novelId}/progress`,
          { chapterId: chapter.id, percent: 10 },
          visitor,
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await call(
          'POST',
          `/novels/${novelId}/chapters/${chapter.id}/comments`,
          { body: '试试' },
          visitor,
        )
      ).status,
    ).toBe(403)
  })

  it('作者可以改自己的作品，别人不行', async () => {
    const writer = await registerVerified('作者甲')
    const other = await registerVerified('作者乙')
    const novelId = await createNovel(writer)
    const chapter = await addChapter(writer, novelId, '第一章', '正文')

    const denied = await call('PUT', `/novels/${novelId}`, { title: '改名' }, other)
    expect(denied.status).toBe(403)
    const deniedChapter = await call(
      'PUT',
      `/novels/${novelId}/chapters/${chapter.id}`,
      { title: '改标题' },
      other,
    )
    expect(deniedChapter.status).toBe(403)
    const deniedDelete = await call('DELETE', `/novels/${novelId}`, undefined, other)
    expect(deniedDelete.status).toBe(403)

    const edited = await call(
      'PUT',
      `/novels/${novelId}`,
      { title: '新名字', intro: '新简介', tags: ['新标签'] },
      writer,
    )
    expect(edited.status).toBe(200)
    const detail = await call('GET', `/novels/${novelId}`, undefined, writer)
    expect(detail.body.data.novel.title).toBe('新名字')
    expect(detail.body.data.novel.tags).toEqual(['新标签'])
  })
})

describe('书架 · 章节管理', () => {
  it('可以调整章节顺序', async () => {
    const writer = await registerVerified('作者甲')
    const novelId = await createNovel(writer)
    const a = await addChapter(writer, novelId, '甲', '甲正文')
    const b = await addChapter(writer, novelId, '乙', '乙正文')
    const c = await addChapter(writer, novelId, '丙', '丙正文')

    const bad = await call(
      'POST',
      `/novels/${novelId}/chapters/order`,
      { ids: [a.id, b.id] },
      writer,
    )
    expect(bad.status).toBe(400)

    const moved = await call(
      'POST',
      `/novels/${novelId}/chapters/order`,
      { ids: [c.id, a.id, b.id] },
      writer,
    )
    expect(moved.status).toBe(200)

    const detail = await call('GET', `/novels/${novelId}`, undefined, writer)
    expect(detail.body.data.chapters.map((ch: any) => ch.id)).toEqual([c.id, a.id, b.id])
    expect(detail.body.data.chapters.map((ch: any) => ch.sort)).toEqual([0, 1, 2])
  })

  it('删除作品会连带清掉章节、互动和进度', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    const reader = await registerVerified('读者乙')
    await call('POST', '/admin/settings', { novelModeration: 'off' }, admin)

    const novelId = await createNovel(writer)
    const chapter = await addChapter(writer, novelId, '第一章', '正文')
    await publishNow(writer, novelId)
    await call('POST', `/novels/${novelId}/like`, {}, reader)
    await call('POST', `/novels/${novelId}/favorite`, {}, reader)
    await call(
      'POST',
      `/novels/${novelId}/progress`,
      { chapterId: chapter.id, percent: 10 },
      reader,
    )
    await call(
      'POST',
      `/novels/${novelId}/chapters/${chapter.id}/comments`,
      { body: '留言' },
      reader,
    )

    const deleted = await call('DELETE', `/novels/${novelId}`, undefined, writer)
    expect(deleted.status).toBe(200)
    expect((await call('GET', `/novels/${novelId}`)).status).toBe(404)

    const favorites = await call('GET', '/me/novels/favorites', undefined, reader)
    expect(favorites.body.data.novels).toHaveLength(0)
    const progress = await call('GET', '/me/novels/progress', undefined, reader)
    expect(progress.body.data.items).toHaveLength(0)
  })
})

describe('书架 · 原创协议', () => {
  it('未同意创作者协议和隐私政策时不能发布', async () => {
    const writer = await registerVerified('未同意协议的人', false)
    const novelId = await createNovel(writer)
    await addChapter(writer, novelId, '第一章', '原创正文')

    const denied = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(denied.status).toBe(403)
    expect(denied.body.code).toBe('need_agreement')
    expect(denied.body.agreements).toContain('bookshelf_author')
    expect(denied.body.agreements).toContain('privacy')

    const before = await call('GET', '/me/agreements', undefined, writer)
    expect(before.body.data.accepted.bookshelf_author).toBe(false)

    const accepted = await call(
      'POST',
      '/me/agreements',
      { agreements: ['bookshelf_author', 'privacy'] },
      writer,
    )
    expect(accepted.status).toBe(200)
    expect(accepted.body.data.accepted.bookshelf_author).toBe(true)
    expect(accepted.body.data.accepted.privacy).toBe(true)

    const submitted = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(submitted.status).toBe(200)
  })

  it('管理员审核通过前也会检查作者是否同意协议', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('未同意但先提交的人', false)
    const novelId = await createNovel(writer)
    await addChapter(writer, novelId, '第一章', '原创正文')

    // 先同意后提交，再撤销无法做到；这里直接构造：提交后清掉同意记录
    await call(
      'POST',
      '/me/agreements',
      { agreements: ['bookshelf_author', 'privacy'] },
      writer,
    )
    await call('POST', `/novels/${novelId}/submit`, {}, writer)
    await env.db
      .prepare('DELETE FROM agreement_acceptances WHERE user_id = (SELECT author_id FROM novels WHERE id = ?)')
      .bind(novelId)
      .run()

    const approved = await call(
      'POST',
      `/admin/novels/${novelId}/review`,
      { action: 'approve' },
      admin,
    )
    expect(approved.status).toBe(403)
    expect(approved.body.code).toBe('need_agreement')
  })
})

describe('书架 · 审核', () => {
  it('整本审核：提交后待审，驳回要理由，通过后公开', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    const novelId = await createNovel(writer, { title: '待审的书' })
    await addChapter(writer, novelId, '第一章', '正文内容')

    const submitted = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(submitted.body.data.status).toBe('pending')

    // 审核中不出现在公开列表
    const publicList = await call('GET', '/novels')
    expect(publicList.body.data.novels).toHaveLength(0)

    const queue = await call('GET', '/admin/novels?kind=book&status=pending', undefined, admin)
    expect(queue.body.data.novels).toHaveLength(1)

    const noNote = await call(
      'POST',
      `/admin/novels/${novelId}/review`,
      { action: 'reject' },
      admin,
    )
    expect(noNote.status).toBe(400)
    expect(noNote.body.error).toContain('理由')

    const rejected = await call(
      'POST',
      `/admin/novels/${novelId}/review`,
      { action: 'reject', note: '开头需要再改改' },
      admin,
    )
    expect(rejected.status).toBe(200)
    const mine = await call('GET', `/novels/${novelId}`, undefined, writer)
    expect(mine.body.data.novel.status).toBe('rejected')
    expect(mine.body.data.novel.reviewNote).toBe('开头需要再改改')

    // 改完重新提交 → 待审 → 通过
    const chapter = mine.body.data.chapters[0]
    await call(
      'PUT',
      `/novels/${novelId}/chapters/${chapter.id}`,
      { content: '改好的正文' },
      writer,
    )
    const again = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(again.body.data.status).toBe('pending')
    const approved = await call(
      'POST',
      `/admin/novels/${novelId}/review`,
      { action: 'approve' },
      admin,
    )
    expect(approved.body.data.status).toBe('published')

    const publicDetail = await call('GET', `/novels/${novelId}`)
    expect(publicDetail.status).toBe(200)
    expect(publicDetail.body.data.novel.reviewNote).toBeNull()
  })

  it('章节审核：逐章提交、逐章通过，未通过的章节不公开', async () => {
    const admin = await bootstrapAdminOnce()
    const writer = await registerVerified('作者甲')
    await call('POST', '/admin/settings', { novelReviewMode: 'chapter' }, admin)

    const novelId = await createNovel(writer)
    const first = await addChapter(writer, novelId, '第一章', '第一章正文')
    const second = await addChapter(writer, novelId, '第二章', '第二章正文')

    // 章节模式下不能整本提交
    const whole = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(whole.status).toBe(400)
    expect(whole.body.error).toContain('逐章')

    const submitFirst = await call(
      'POST',
      `/novels/${novelId}/chapters/${first.id}/submit`,
      {},
      writer,
    )
    expect(submitFirst.body.data.status).toBe('pending')

    const queue = await call(
      'GET',
      '/admin/novels?kind=chapter&status=pending',
      undefined,
      admin,
    )
    expect(queue.body.data.chapters).toHaveLength(1)
    expect(queue.body.data.chapters[0].novelTitle).toBe('测试小说')

    const noNote = await call(
      'POST',
      `/admin/novels/${novelId}/chapters/${first.id}/review`,
      { action: 'reject' },
      admin,
    )
    expect(noNote.status).toBe(400)

    // 未提交的章节不在待审队列，不能直接审核
    const draftReview = await call(
      'POST',
      `/admin/novels/${novelId}/chapters/${second.id}/review`,
      { action: 'reject', note: '还没写完' },
      admin,
    )
    expect(draftReview.status).toBe(400)

    await call('POST', `/novels/${novelId}/chapters/${second.id}/submit`, {}, writer)
    const rejectSecond = await call(
      'POST',
      `/admin/novels/${novelId}/chapters/${second.id}/review`,
      { action: 'reject', note: '还没写完' },
      admin,
    )
    expect(rejectSecond.status).toBe(200)

    const approve = await call(
      'POST',
      `/admin/novels/${novelId}/chapters/${first.id}/review`,
      { action: 'approve' },
      admin,
    )
    expect(approve.body.data.status).toBe('published')

    const publicDetail = await call('GET', `/novels/${novelId}`)
    expect(publicDetail.status).toBe(200)
    expect(publicDetail.body.data.novel.status).toBe('published')
    expect(publicDetail.body.data.chapters).toHaveLength(1)
    expect(publicDetail.body.data.chapters[0].id).toBe(first.id)

    // 编辑已发布章节会重新进入待审，并从公开目录消失
    await call(
      'PUT',
      `/novels/${novelId}/chapters/${first.id}`,
      { content: '改过之后要再审' },
      writer,
    )
    const afterEdit = await call('GET', `/novels/${novelId}`)
    expect(afterEdit.body.data.chapters).toHaveLength(0)
    const mine = await call('GET', `/novels/${novelId}`, undefined, writer)
    expect(mine.body.data.chapters[0].status).toBe('pending')
  })

  it('没有内容不能提交，非作者不能提交', async () => {
    const writer = await registerVerified('作者甲')
    const other = await registerVerified('作者乙')
    const novelId = await createNovel(writer)
    const empty = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(empty.status).toBe(400)

    const chapter = await addChapter(writer, novelId, '第一章', '')
    expect(chapter.sort).toBe(0)
    const submit = await call('POST', `/novels/${novelId}/submit`, {}, writer)
    expect(submit.status).toBe(400)
    expect(submit.body.error).toContain('没写内容')

    await call('PUT', `/novels/${novelId}/chapters/${chapter.id}`, { content: '正文' }, writer)
    const notMine = await call('POST', `/novels/${novelId}/submit`, {}, other)
    expect(notMine.status).toBe(403)
  })

  it('管理员审核列表需要权限', async () => {
    const anon = await call('GET', '/admin/novels')
    expect(anon.status).toBe(401)

    const visitor = await registerVisitor('路人甲')
    const res = await call('GET', '/admin/novels', undefined, visitor)
    expect(res.status).toBe(403)

    const writer = await registerVerified('作者甲')
    const forbidden = await call('GET', '/admin/novels', undefined, writer)
    expect(forbidden.status).toBe(403)
  })
})
