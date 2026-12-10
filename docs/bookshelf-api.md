# 书架接口（Bookshelf API）

> 状态：接口层已完成，页面尚未接入。所有接口都在 `/api` 下，返回统一为 `{ ok: true, data }` 或 `{ ok: false, error }`。

## 一、权限

| 行为 | 谁可以 |
| --- | --- |
| 阅读公开作品（`visibility=public`） | 所有人（含未登录） |
| 阅读认证作品（`visibility=verified`） | 已登录且 `verified=true` 的密钥用户 |
| 创作、改作品、提交审核 | 作品作者本人 |
| 点赞、收藏、章节评论、同步进度 | 密钥注册用户（`verified=true`，含学校认证/剧组认证）；管理员同样放行 |
| 审核、审核队列、书架设置 | 拥有 `content:publish` 权限的管理员 |

未登录访问受限接口返回 `401`，登录但无权限返回 `403`。

## 二、全局设置

公开设置 `GET /settings` 现在额外返回书架相关字段：

```json
{
  "moderation": "on",
  "novelModeration": "on",
  "novelReviewMode": "book"
}
```

管理员用 `POST /admin/settings`（需要 `content:publish`）修改：

```json
{ "novelModeration": "on", "novelReviewMode": "chapter" }
```

- `novelModeration`：`on` 需要审核，`off` 提交即发布
- `novelReviewMode`：`book` 整本审核，`chapter` 逐章审核

## 三、状态机

作品 `novels.status`：`draft` → `pending` → `published` / `rejected`

章节 `novel_chapters.status`：`draft` → `pending` → `published` / `rejected`

- 新建作品、新建章节都是 `draft`，不会出现在公开列表里。
- `novelModeration=off`：`POST /novels/:id/submit` 直接发布整本；`/chapters/:cid/submit` 直接发布单章。
- `book` 模式：只能整本提交；审核通过后作品与待审章节一起发布；驳回时作品变成 `rejected`，待审章节退回 `draft`，理由写在作品的 `reviewNote`。
- `chapter` 模式：只能逐章提交；任意一章通过后作品即 `published`，目录里只出现已通过的章节。单章驳回时理由写在该章的 `reviewNote`。
- 已发布章节被作者修改后，若审核开启，会自动回到 `pending` 并从公开目录消失，待重新审核。

## 四、作品

### GET /novels

公开列表，只返回 `published`，并按 `visibility` 过滤。

查询参数：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `sort` | `latest` | `latest` / `hot`（点赞数）/ `updated` |
| `tag` | — | 精确匹配一个标签 |
| `q` | — | 书名模糊搜索 |
| `limit` | 20 | 1–50 |
| `offset` | 0 | 偏移 |

返回 `novels[]`，每项：

```json
{
  "id": "a1b2c3d4",
  "title": "夏日来信",
  "intro": "简介",
  "coverSeed": "夏日来信",
  "hasCover": false,
  "coverVersion": null,
  "tags": ["校园"],
  "visibility": "public",
  "status": "published",
  "reviewNote": null,
  "wordCount": 1234,
  "uploadMode": "chapter",
  "createdAt": "2026-12-01T00:00:00.000Z",
  "updatedAt": "...",
  "publishedAt": "...",
  "author": "作者名",
  "authorId": "user-id",
  "avatar": null,
  "uid": "20001",
  "likes": 3,
  "favorites": 1,
  "chapterCount": 2,
  "publishedChapters": 0
}
```

### POST /novels

创建草稿，需要认证用户。

```json
{
  "title": "夏日来信",
  "intro": "简介",
  "tags": ["校园", "日常"],
  "visibility": "public",
  "coverSeed": "可选，不填就用书名",
  "uploadMode": "chapter"
}
```

限制：书名 ≤40 字，简介 ≤1000 字，标签最多 5 个、每个 ≤12 字，`visibility` 只有 `public` / `verified`。返回 `{ "id": "..." }`。

### GET /novels/:id

作品详情 + 目录。作者或管理员能看到所有章节及状态；其他访客只看到已发布章节。

```json
{
  "novel": { "...同列表项..." },
  "chapters": [{ "id": "...", "novelId": "...", "title": "第一章", "sort": 0, "wordCount": 100, "status": "published", "reviewNote": null, "createdAt": "...", "updatedAt": "..." }],
  "liked": false,
  "favorited": false,
  "owner": false,
  "progress": { "chapterId": "...", "percent": 42, "updatedAt": "..." }
}
```

认证作品对未认证用户返回 `403`，未登录返回 `401`；不存在或未发布返回 `404`。

### PUT /novels/:id

作者修改作品信息，字段均可选：`title` / `intro` / `tags` / `visibility` / `coverSeed` / `uploadMode`。

### DELETE /novels/:id

作者或管理员删除，连带清理章节、评论、点赞、收藏、进度和自定义封面。

### POST /novels/:id/cover

作者上传自定义封面。请求体：

```json
{ "name": "cover.png", "mime": "image/png", "content": "base64..." }
```

只支持 `image/jpeg` / `image/png` / `image/webp`，原图解码后不超过 1MB。返回 `{ "hasCover": true }`。

### DELETE /novels/:id/cover

恢复成按书名生成的 SVG 封面。

### GET /novel-covers/:id

公开读取自定义封面图片（带缓存头）。没有上传过时返回 404。

作品列表和详情里的 `hasCover` / `coverVersion` 用来拼接图片地址：

```
/api/novel-covers/{id}?v={coverVersion}
```

没有 `hasCover` 时由前端用 `coverSeed` 和书名生成 SVG，不需要存储。

### POST /novels/:id/submit

作者整本提交。至少一章、每章都要有正文。

- 审核关闭 → `{ "status": "published" }`
- 整本审核 → `{ "status": "pending" }`
- 章节审核模式下调用返回 `400`

### GET /me/novels

我的创作（全部状态），按 `updatedAt` 倒序。返回 `{ novels: [...] }`。

## 五、章节

### GET /novels/:id/chapters

目录。公开访问只看已发布章节；作者/管理员看全部。

### POST /novels/:id/chapters

```json
{ "title": "第一章", "content": "正文" }
```

返回 `{ "id": "...", "sort": 0 }`。允许先建空章节，提交审核时才校验正文。

### GET /novels/:id/chapters/:cid

阅读页正文：

```json
{
  "chapter": { "id": "...", "title": "第一章", "content": "正文", "wordCount": 2, "status": "published", "...": "..." },
  "novel": { "id": "...", "title": "...", "visibility": "public", "status": "published", "author": "作者", "avatar": null, "authorId": "..." },
  "prevId": null,
  "nextId": "下一章-id"
}
```

`prevId` / `nextId` 基于当前用户可见的章节顺序。

### PUT /novels/:id/chapters/:cid

作者修改，字段可选：`title` / `content` / `sort`。返回 `{ "id": "...", "status": "published" }`（被审核打回时 `status` 会变成 `pending`）。

### DELETE /novels/:id/chapters/:cid

作者删除，连带清理该章评论。

### POST /novels/:id/chapters/order

```json
{ "ids": ["第三章-id", "第一章-id", "第二章-id"] }
```

必须把作品的**全部**章节各列一次，按数组顺序重排 `sort`。

### POST /novels/:id/chapters/:cid/submit

章节审核模式下逐章提交。整本审核模式下调用返回 `400`；审核关闭时直接发布。

## 六、互动

### POST /novels/:id/like

切换点赞。返回 `{ "liked": true, "likes": 12 }`。

### POST /novels/:id/favorite

切换收藏。返回 `{ "favorited": true, "favorites": 3 }`。

### GET /me/novels/favorites

我的收藏，`novels[]` 里额外带 `favoritedAt`。

### POST /novels/:id/progress

```json
{ "chapterId": "...", "percent": 42 }
```

`percent` 取值 0–100，同一本书只保留一条（覆盖更新）。

### GET /me/novels/progress

继续阅读列表，按最近阅读倒序：

```json
{
  "items": [
    {
      "novelId": "...",
      "novelTitle": "...",
      "coverSeed": "...",
      "tags": [],
      "author": "...",
      "avatar": null,
      "uid": "20001",
      "chapterId": "...",
      "chapterTitle": "第一章",
      "chapterSort": 0,
      "percent": 42,
      "updatedAt": "..."
    }
  ]
}
```

### GET /novels/:id/chapters/:cid/comments

章节评论，按时间正序：

```json
{ "comments": [{ "id": "...", "body": "好看", "createdAt": "...", "author": "读者", "avatar": null, "avatarFrame": null, "uid": "20002", "mine": false }] }
```

### POST /novels/:id/chapters/:cid/comments

```json
{ "body": "好看" }
```

正文 ≤200 字，1 分钟最多 5 条。返回 `{ "id": "..." }`。

## 七、管理端

### GET /admin/novels?kind=book|chapter&status=pending

审核队列。`kind=book` 返回 `{ novels: [...] }`；`kind=chapter` 返回 `{ chapters: [...] }`，章节项带 `novelTitle`、`visibility`、`author`、`reviewNote`。

### POST /admin/novels/:id/review

```json
{ "action": "approve" }
{ "action": "reject", "note": "驳回理由（必填，≤200 字）" }
```

只接受 `pending` 状态；通过后作品与待审章节一起发布；驳回后作品 `rejected`、待审章节退回 `draft`。

### POST /admin/novels/:id/chapters/:cid/review

同上，单章审核，只接受 `pending` 状态。通过后该章发布；作品首次有章节通过时自动变成 `published`。

## 八、错误约定

| 场景 | 状态码 |
| --- | --- |
| 未登录 | 401 |
| 登录但非认证用户 / 非作者 / 无管理权限 | 403 |
| 参数不合法、提交空章节、驳回没写理由、审核非待审内容 | 400 |
| 作品/章节不存在或不可见 | 404 |
| 点赞、评论点太快 | 429 |
