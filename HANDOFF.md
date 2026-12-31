# YACC 主站 · 交接说明（2026-12-08）

## 一、基本盘

| 项 | 值 |
| --- | --- |
| 本地目录 | `/Users/wangpeiyu/Desktop/yaccexe` |
| 仓库 | `github.com/yacc-2024/yacc`（分支 main） |
| 线上 | `https://yacc2026.pages.dev` |
| 部署 | Cloudflare Pages，推 main 自动构建 |
| 数据库 | Cloudflare D1（本地用 `node:sqlite`） |
| 技术栈 | React 18 + TS + Vite 5 + 自定义 CSS 变量；服务端 Cloudflare Pages Functions → `server/app.ts` |
| 测试 | Vitest：`tests/api`（171 个）+ `tests/integration`（107 个），共 278 个 |

**跑测试（必须单进程，否则偶发卡住）**
```bash
node node_modules/vitest/vitest.mjs run --pool=forks --poolOptions.forks.singleFork=true tests/api tests/integration
```

**构建**：`node node_modules/vite/bin/vite.js build`

**推送**：`GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=no" git push origin main`
（网络不稳时先 `git fetch` 再 `git rebase origin/main`；CI 会自动提交 APK 更新，容易造成非快进）

## 二、已完成的功能（都在线上）

| 模块 | 状态 | 关键位置 |
| --- | --- | --- |
| 主页 / 成员 / 论坛 / 作品 / 我的 | ✅ | `src/pages/` |
| 登录注册、密钥、设备管理（主设备 / 同时登录 / 单机登录 / 设备记忆 / 主设备转让） | ✅ | `server/app.ts` `/auth/*`、`src/pages/Devices.tsx`、`docs/login-devices.md` |
| 管理员后台（内容、成员、作品、数据、账号、评论、更新日志） | ✅ | `src/pages/admin/` |
| 积分、等级、商城、任务、头像框、铭牌、称号 | ✅ | `POINT_RULES`、`/admin/*` |
| 合作伙伴（原赞助）主页皮肤、年份区间 | ✅ | `src/pages/Sponsors.tsx` |
| 消息中心（社交 / 系统两栏，系统消息已读未读、查看与回复、7 天可改；回复连同原消息封存为档案，可随时调取；多字段/提示词/必填、四种样式、落款、多人发送；批量发送草稿/撤回/删除已撤回档案） | ✅ | `src/pages/Notifications.tsx`、`src/pages/admin/Messages.tsx`、`/admin/messages*`、`/me/messages*` |
| 存储抽象层（D1 驱动，可换 R2/OSS） | ✅ | `server/storage.ts` |
| 账号列表 LIMIT 500、密钥逐条/批量复制 | ✅ | `Online.tsx` |
| 首屏优化（内容缓存、路由懒加载） | ✅ | `src/lib/api.ts`、`src/App.tsx` |
| 大屏 / 希沃白板适配（视口修正、界面缩放、老设备性能模式、`/device-check`） | ✅ | `src/lib/display.ts`、`src/pages/DeviceCheck.tsx`、`docs/display-compat.md` |
| 书架原创协议（用户协议 / 隐私政策 / 创作者协议 / 内容规范、发布前同意、同意记录） | ✅ | `docs/legal/`、`src/pages/Legal.tsx`、`server/app.ts` `/me/agreements` |
| 举报与处罚（帖子/评论/书架/用户举报，管理端警告、限制互动、暂停发布、冻结与解除） | ✅ | `src/components/ReportButton.tsx`、`src/pages/admin/Reports.tsx`、`/reports`、`/admin/reports*` |
| 书架 Word 导入（.docx 解析、按标题拆章、导入预览调整；图片不导入） | ✅ | `src/lib/docx.ts`、`src/pages/shelf/Write.tsx`、`public/vendor/mammoth.browser.min.js` |
| 书架自定义封面（上传、双指缩放/单指拖动裁剪、压缩、恢复默认、全站显示；头像裁剪同样支持双指缩放） | ✅ | `server/app.ts` `/novels/:id/cover`、`src/components/ImageCropper.tsx`、`src/components/ShelfCover.tsx` |
| 接口缓存与加载优化（GET 内存缓存 5 分钟＋本地持久缓存、后台静默刷新、并发合并、按路径失效、下拉刷新清缓存、首屏 health/content 并行、健康检查 5 分钟内复用；服务端关键查询并行化） | ✅ | `src/lib/api.ts`、`src/state/AppContext.tsx`、`server/app.ts` |
| 液态玻璃底栏（网站） | ❌ 已回滚，勿再动 | 回滚点 tag `glass-stable-2` 是 Android 版本用 |

## 三、进行中：书架（小说 / 文章区）

**已完成**
- 数据库表（`server/schema.ts`），`novel_chapters` 已补 `review_note`
- **接口全套（2026-12-08）**：作品 CRUD、章节 CRUD/排序/逐章提交、列表/详情/目录、点赞、收藏、章节评论、阅读进度、我的创作/收藏/继续阅读、管理端审核队列与整本/逐章审核
- 权限：写与互动 = `verified`（密钥注册用户）；阅读 = 公开作品所有人、`visibility=verified` 仅认证用户
- 审核：`novel_moderation` 开关 + `novel_review_mode`（book/chapter），驳回必填理由
- 接口文档：`docs/bookshelf-api.md`
- **页面（2026-12-08）**：书架首页（搜索/标签/排序/继续阅读）、作品详情+目录、阅读页（滚动/翻页、字号、行高、四种背景、自动翻页、进度记忆、章节评论）、我的创作、作品/章节编辑页、书架收藏、后台书架审核与发布设置
- 底栏保持 5 个标签、论坛居中；书架从「作品」页顶部的「影视作品 / 书架」切换进入，侧栏「作品」同样覆盖书架
- 测试：`tests/api/novels.test.ts`（15 个）、`tests/integration/shelf.test.tsx`（5 个）

| 表 | 用途 |
| --- | --- |
| `novels` | 作品：author_id, title, intro, cover_seed, tags, visibility(public/verified), status(draft/pending/published/rejected), review_note, word_count, upload_mode |
| `novel_chapters` | 章节：novel_id, title, content, sort, word_count, status, review_note |
| `novel_likes` / `novel_favorites` | 点赞 / 收藏 |
| `chapter_comments` | 章节评论 |
| `novel_progress` | 阅读进度 |

**待做**
1. 页面细节：阅读页翻页模式的真机手感、书架首页加载更多/空状态可以继续打磨
2. 封面自定义已接上；后续可以考虑封面裁剪框，而不是自动居中裁剪
3. Word 导入已用 `public/vendor/mammoth.browser.min.js` 浏览器端解析（未加 npm 依赖），只支持 `.docx`，图片不导入

## 四、Android App（暂停）

| 项 | 值 |
| --- | --- |
| 工程 | `native-glass/`（Kotlin + Compose + miuix-blur + AGSL 液态玻璃） |
| 打包 | GitHub Actions `android-glass.yml`，成功后发布到 `public/apk/yacc-glass.apk` 并同步到站点 `/apk/yacc-glass.apk` |
| 现状 | 底栏可用（色散正常），**侧滑返回仍无效**，五个页面为示意内容 |
| 回退标签 | `glass-stable-2` |

## 五、约定与坑

- 底栏固定 5 个标签：主页 / 成员 / 论坛 / 作品 / 我的；论坛在正中间，进入论坛后中间变成快速发帖。书架从「作品」页顶部的「影视作品 / 书架」切换进入，不要再把书架塞回底栏
- 后端 GET 有 5 分钟内存缓存（消息类 10 秒），书架/商城/消息/主页等还会写一份本地持久缓存，先用旧数据再后台刷新；写操作按路径失效，下拉刷新会全清
- 首屏的 health 与 content 并行；health 成功后在当前标签页复用 5 分钟，避免每次刷新都多等一次
- 新页面读接口尽量复用 `api` 里的调用，才能吃到缓存和并发合并

- **测试不可删、不可降标准**；每改必跑
- 视觉改动先本地验证，不能验证就不要推线上
- 改库文件（`liquid/Lens.kt` 等）前先确认，改坏了色散会消失
- `SCHEMA_VERSION` 每次加列都要升级，否则线上跳过迁移
- 推送若被拒：`git fetch` → `git rebase origin/main` → 再推；必要时 `--force`
- 后台入口权限：`users:edit`（系统消息）、`content:publish`（内容/商品/任务）
- 登录设备：注册设备是主设备；新设备需要已有设备批准，批准时选同时登录/单机登录；授权过即记住；主设备可移除设备、可转让，不能删自己
- 书架发布前必须同意 `bookshelf_author` + `privacy`（当前版本 `2026-12-10`）；服务端在提交和管理员审核时都会检查，别只在前端加勾选
- 公开更新日志只写用户能操作到的变化；`ensureChangelogSeed` 会删掉 `1.1.19` 并过滤「管理员 / 管理端 / 后台管理 / 审核列表」等后台改动，新增日志不要写管理端功能
- 设备身份用浏览器本地 `deviceId`，不用 IP；老数据用 `name:设备名` 兜底；说明见 `docs/login-devices.md`
- 管理员账号：`yacc-admin`（超级管理员，密码由 `ensureSuperadmin` 管理）

## 六、下一步第一件事

书架接口、页面、原创协议、举报处罚和 Word 导入都已上线。新会话说：**「继续做书架收尾」**，按第三节「待做」推进即可。

## 七、灵宠养成（2026-12-25，已实现，待推送上线）

PRD：`docs/pet-game-prd.md`（规则、数据模型、接口、页面、测试、阶段 全在里面）。

**已落地**

- 数据表（`server/schema.ts`）：`pets`、`pet_rooms`、`pet_batches`、`pet_draws`、`pet_actions`、`pet_battles`、`pet_quests`、`pet_point_ledger`
- 服务端：`server/pets.ts`（配置 `settings.pet_config` / 抽取 / 十连选一 / 首只 / 行动 / 升级形态 / 小窝扩位 / 放生 / 对战 / 榜单 / 封神 / 新手任务 / 管理端配置）
- 路由（`src/App.tsx`）：`/pets`、`/pets/draw`、`/pets/:id`、`/pets/rank`、`/pets/battle/:id`、`/admin/pets`
- 页面：`src/pages/pets/*`（Pets / Draw / PetDetail / Rank / Battle）、`src/pages/admin/Pets.tsx`
- 入口：`Me.tsx` 加「灵宠系统」；`UserProfile.tsx` 加「展示灵宠」卡片 + 挑战（选自己的灵宠→发起）；`Notifications.tsx` 支持 `pet_battle` 通知跳转
- 样式：`src/styles/pets.css`（`main.tsx` 引入）；不用图片资源，元素字 + 稀有度配色
- `server/db.ts`：`PreparedStatement.run()` 现在返回 `{ changes }`（原子扣分 / 防重复用）
- `SCHEMA_VERSION` 升到 `2026-12-25a`（老库会自动建新表）
- 测试：`tests/api/pets.test.ts` 23 条；路由冒烟 `tests/integration/routes.test.tsx` 加 /pets、/admin/pets → 全量 303 通过；`tsc --noEmit` + `vite build` 通过

**关键约定**

- 仅 `verified` 可玩；积分扣 `user_stats.points`
- 所有数值在 settings `pet_config`（管理后台 /admin/pets 的 JSON 编辑保存，立即生效；概率合计必须 100%）
- 首只免费 → 新手任务链合计 4500 经验 → 10 级开灵宠小窝（10 格，默认 1 格，扩位 100×n）
- 升级经验 = 等级×100；上限 150/280/520/1314/不限；战力 = √(攻×防)+血×0.05+智×0.5
- 十连：10 张选 1，其余消失；保底至少 1 张史诗+
- 对战：服务端自动回合制，败者 status=dead；每日 5 场，同对手 1 次/天；`trial:true` 是新手试炼木桩（不占次数）
- 封神：等级≥1000 且 战力≥1888888 且 形态到超级体 → 自动封神
- **预置品种池（2026-12-25 晚加）**：`server/petSpeciesSeed.ts` 400 个品种（普通 200 / 稀有 100 / 史诗 60 / 传说 40，典藏池空）；图片 `public/pet-art/*.svg` 400 张（`scripts/gen-pet-species.py` 生成）；`ensurePetSpeciesSeed` 自动种库（settings `pet_species_seed`）；`pet_species.rarity` 可选分池 → 抽取时优先同级别池，其次「不限」池；`SCHEMA_VERSION = 2026-12-25c`
- **品种/图片（2026-12-25 晚加）**：`pet_species` 表 + `pets.species_id`；品种只定外观与默认名（不绑元素/稀有度），抽到从启用品种随机取。`/admin/pets` 有「品种管理」（新增/上传图/停用/删除）。图片存 `file_blobs`（key `pet-species:{id}`），公开读 `GET /api/pet-species/:id/image`。前端 `<PetArt>` 有图用图、无图退回元素字占位。SCHEMA_VERSION → `2026-12-25b`。测试 +5 条（共 28 条 pets API）
- `daily_date` 按北京时间做每日刷新（精力回满 + 心情重掷），在 /pets/me、行动、对战时懒执行

**下一步**：`git add -A && git commit -m "feat: 灵宠养成" && git push origin main`（Cloudflare 自动构建）。上线后先在 /admin/pets 看一眼配置，再用认证号领首只走一遍新手任务。

**管理员展开调整灵宠数值（2026-12-25 追加）**

- `/admin/pets` 全服灵宠：搜索（灵宠名/主人名/UID）+ 分页（20/页，total），每行「展开调整」
- 展开可改：名字、性别、元素、稀有度、品种、等级、经验、攻/防/血/智、当前精力、精力上限、心情、状态、成长基准四项、展示、封神
- `POST /api/admin/pets/:id` 已改为**全字段 patch**（只改传了的字段）；服务端校验等级上限 / 枚举，自动重算 power、达标自动封神、10 级自动 maybeOpenRoom、shown 同主人唯一
- 新文件 `src/pages/admin/PetEditForm.tsx`；`api.adminPetList(q, offset, limit)` 返回 `{items,total,offset,limit}`；新增 `api.adminUpdatePet(id, patch)`
- 测试：pets API 30 → 35 条（管理员数值/校验/权限/品种封神展示/搜索分页），全量 → 315

**玩家改名已关闭（2026-12-26）**

- 玩家不能自由改名：`POST /pets/:id/rename` 直接 400「改名需要使用改名卡，该道具还没开放」；详情页的改名输入框已换成「需要『改名卡』（后续开放）」提示
- 改名卡道具本期不做；管理员仍可在 /admin/pets 展开面板改名字
- 测试：pets API 35 → 36 条，全量 → 316

**2026-12-26 小改**

- 「灵宠乐园」更名「灵宠系统」；Me 入口去掉介绍小字；Home Hero 下方新增灵宠系统入口卡片（`.home-pet-entry`）
- 后台品种管理：新增品种可直接带图上传（名字/简介/稀有度/排序 + 图片）；每品种可「编辑全部内容」；典藏 = 稀有度选 collection
- 改动文件：`src/pages/Me.tsx`、`src/pages/Home.tsx`、`src/pages/pets/Pets.tsx`、`src/pages/admin/Pets.tsx`、`src/styles/pets.css`

**UI 优化（2026-12-26）**

- `src/styles/pets.css` 末尾追加了整套 UI 覆盖（稀有度 --pc-soft、钱包光晕、卡片 lv 角标/经验条、小窝圆点、任务进度条、召唤按钮、hero 大图、榜单 podium）
- `Pets.tsx` 结构微调：wallet / 卡片 / slots / quest / 封神榜链接 `?scope=deify`
- `Rank.tsx` 读 URL `?scope=` 初始 tab；前三名 class `pet-rank__row--top --1/2/3`
- `Draw.tsx` 抽卡按钮改成 `.pet-draw-btn` 两张召唤卡（CSS 自定义按钮，不再是 .btn）
- 仍保留全部测试 317 通过

**修复：查榜任务不完成（2026-12-26）**

- 新增 `POST /api/pets/quests/view` `{scope:'power'|'deify'}`，Rank 页进入/切 tab 时（认证用户）先 POST 再拉榜
- 原因：GET /pets/leaderboard 被 api.call 缓存 → 没发请求；/pets/me 也缓存 → 返回后任务状态还是旧的
- GET leaderboard 里的 bump 仍保留（幂等）
- pets API 37 条，全量 318

**管理员全服发放（2026-12-26）**

- `/admin/pets` 新增「全服发放」：普通积分 / 会员积分 / 商城商品（每人数量可选）、范围「全服所有人 / 仅认证成员」、备注、发放历史记录
- 新表 `asset_grants`；接口 `GET/POST /api/admin/grants`（权限 users:edit 或 superadmin）
- 积分用集合同步 UPDATE；商品用 purchases 批量 INSERT（10 行/批，避开 D1 100 绑定参数）
- 后台 pets 页加载：`api.adminGrants()`；商品来源先 `api.admin.products()`，无 content:publish 时退回 `api.store()`
- SCHEMA_VERSION `2026-12-26a`；pets API 41 条，全量 322

**新手任务保底 Lv.10（2026-12-26）**

- `bumpQuest` 现在先检查用户有没有灵宠；没有就 return（不推进任务）→ 修「没领首只先看榜导致 view 任务完成却没地方发经验」
- 新增 `ensureNewbieLevel10(db, userId, cfg)`：7 个新手任务全 completed 后，第一只灵宠 <10 级就按差额补齐到 10 级
- 调用时机：`bumpQuest` 完成任务后 + `GET /pets/me`（可修复历史漏发）
- 测试：pets API 44 条（全量 325）

**十连可全部放弃（2026-12-26）**

- 新接口 `POST /pets/draw/abandon {batchId}` → 批次 status `abandoned`，按 cost × `gacha.tenAbandonRefundRate`(默认 0.1) floor 返还积分，写 ledger `draw_abandon_refund`
- `/pets/me` pendingBatches 加 `cost/refund`；`/pets/draw` ten 响应加 `refund`
- 抽取页十连结果：提示条 + 「全部放弃」按钮 + 确认弹窗
- 测试：pets API 47 条，全量 328

**数值平衡：四维 ÷10（2026-12-26）**

- 初始 stats.initialRanges 全部 ÷10（普通 atk 10–110 … 典藏 4000–7200）；power 公式 `√(攻×防)×atkDefWeight(10) + 血×hpWeight(0.5) + 智×intelWeight(5)`，档位不变
- battle.damageScale = 10，战斗伤害量级不变
- `getPetConfig` 里：老配置没有 balanceVersion 就把 stats/power/battle 的 scale 字段换成新默认并写回
- `ensurePetBalanceV2(db)`（app.ensureSchema 里调）：已有 pets 的四维+base ÷10、power 重算，pending pet_batches.items 四维也 ÷10，settings `pet_balance_version='2'`
- tests pets API 49 条，全量 330

**数值平衡 v3（2026-12-26）**

- 初始战力档：普通 150–2000 / 稀有 1500–4000 / 史诗 3000–8000 / 传说 5000–10000 / 典藏 8000–15000
- `stats.initialRanges` 重算（普通 atk 10–100 … 典藏 400–750）；公式不变（√×10 + 血×0.5 + 智×5）
- `balanceVersion: 3`；老配置自动重置 stats
- 新增 `ensurePetBalanceV3(db)`（app.ensureSchema 调）：已有灵宠按旧档相对位置映射进新档，base 同 factor，pending 批次 items 也缩放；`pet_balance_version='3'`
- 测试 pets API 49 条

**事故修复：v3 迁移循环 + v4 重铺（2026-12-26）**

- bug：v2/v3 迁移守卫写成 `=== '2'/'3'` → v3 写 3 后 v2 又会跑（÷10），v3 再把战力映射回下限 → 每个请求循环压一次，存量灵宠都被压到各档下限
- 修复 `cc34ca0`：守卫 `Number(mark.value) >= N`；加了「v3 后调 v2/v3 不改数值」的回归测试
- v4：`ensurePetBalanceV4(db)` 用 id 哈希在新档内重新铺开存量灵宠（四维等比缩到 target、base 同 factor、pending items 同样）；`pet_balance_version='4'`
- 测试 pets API 51 条

**品质概率调整（2026-12-26）**

- 需求 55/35/15/5/0.1 合计 110.1 → 归一化：common 55/110.1、rare 35/110.1、epic 15/110.1、legend 5/110.1、collection 0.1/110.1
- `balanceVersion → 5`，getPetConfig 迁移时重置 `gacha.rates`
- 测试加了归一化断言；pets API 51 条

**签到 / 仓库 / 灵宠商店 / 封神榜排序 / 后台 UI 重构（2026-12-26）**

- 新表：pet_items、pet_inventory、pet_checkins；SCHEMA_VERSION `2026-12-26b`
- 签到：GET /pets/me 每天首次自动（verified）→ +1000 分、exp_pill×10、revive_card×10（pet_config.checkin 可调）
- 道具：ensurePetItemsSeed 默认 exp_pill(100经验/100分) revive_card(500分)；POST /pets/:id/use
- 商店：GET /pets/shop、POST /pets/shop/buy；页面 /pets/shop、/pets/inventory（App.tsx 已加路由）
- 后台 /admin/pets 改成 5 标签（品种/数值配置/全服灵宠/全服发放/商店道具）；品种加搜索+稀有度筛选+12/页分页
- 新 admin API：GET/POST /admin/pet-items、DELETE /admin/pet-items/:id; 记得 guard 里加了 `/admin/pet-items`
- 封神榜：ORDER BY power DESC...；Rank.tsx 文案改掉时间排序
- 删了 Draw.tsx 里「概率可在管理员后台调整」；其它用户端没这类字
- pets API 56 条（全量 337 左右）

**商店「仓库已有」位置 + 经验丹批量使用（2026-12-26）**

- Shop.tsx：「仓库已有：N」放购买按钮下面；去掉 meta 里的「已有 N」
- Inventory.tsx：使用弹层加 useCount 输入 + 全部按钮；api.petsUseItem(petId,itemId,count)
- server use 端点加 count：经验丹循环 giveExp、到满级自动停并退回多扣的；复活卡 count 必须 1；返回 used
- pets API 57 条

**设备登录代批 / 精力恢复制 / 精力丹（2026-12-26）**

- admin API：GET /admin/login-requests、POST /admin/login-requests/:id（users:edit）；页面 /admin/login-requests + Index 入口
- config：energy.max=100、regenMinutes=5；energyCost.perLevelDiscount=0.005、minRatio=0.2；energyBuff chance=.4 mult=1.5 minutes=120
- 精力：ensureEnergy 懒恢复；ensureDaily 只刷心情；growExp 不再涨 energy_max；新增列 energy_at/buff_*；ensurePetEnergyRules 迁移清零 energy_max=100
- 新道具：energy_pill_low 聚气丹 50% 120分；energy_pill_high 九转回灵丹 回满 400分 40% 灵光护体（2h经验×1.5）；seed 版本 2→4 items
- SCHEMA_VERSION 2026-12-26c；pets 测试 61 条

**数值配置表单化 + 签到 items（2026-12-26）**

- 新 `src/pages/admin/PetConfigEditor.tsx`：按分组自动 flatten 所有数值输入，含概率合计提示、tenPity select、数值数组 CSV、checkin 道具行编辑、高级 JSON 折叠
- Pets.tsx 的 config tab 换成 PetConfigEditor；CSS .pet-config-section 等
- checkin 模型：`{points, items:[{itemId,count}]}`；getPetConfig 兼容旧 expPill/reviveCard → items；doPetCheckin 循环发各道具并返回 name
- api.ts PetCheckin.reward 类型改 items；Pets.tsx toast 动态
- pets 测试 62 条（新增改签到配置测试）

**商店批量购买（2026-12-26）**

- Shop.tsx：qty state(req per item) + −/＋ + 输入 + 最多买 N + 合计 + 购买 ×N；调用 api.petsBuy(id,n)
- CSS .pet-shop-qty
- 后端 shop/buy 原已支持 count（1~99）；测试 63 条

**兑换 / 确认优化 / 随机事件 / 清心涤尘丹 / 经验曲线（2026-12-26）**

- /store/exchange（1:10）+ Store 兑换 Sheet & 积分不足自动弹；Draw/Shop 兑换链接
- ConfirmProvider todayKey + localStorage（北京日期），Draw 三个确认框用；十连「全部放弃」→「十连抽取」= 确认放弃返10%后自动再 draw ten
- config: randomEvents{chance,events[]}、level.earlyExpBoost/earlyExpBoostMaxLevel/expLevelExponent；行动 expMul 10/10/15→12/12/18，属性范围上调
- pets.effects JSON、pet_random_quizzes 表、POST /pets/quiz-answer、/pets/me quizzes、PetDetail 问答 Sheet & 效果徽章
- 新道具 cleanse_pill 清心涤尘丹 800 分（seed 3）；清 debuff + 差心情→normal；不能复活
- 后台数值配置新增 RandomEventsEditor；PetItemAdmin 加 cleanse 类型
- SCHEMA_VERSION 2026-12-26d；pets 测试 67 条

**战力榜 Top20 + 每周天榜称号（2026-12-26）**

- petWeekInfo() 北京时间周界；ensurePetWeeklyTitles() 在 handlePetRoutes 入口调用（settings pet_weekly_settle + 原子 UPDATE claim）
- 称号：1 天榜·破晓执炬 tianbang1；2 天榜·守夜星辰 tianbang2；3 天榜·回声之刃 tianbang3；4-20 天榜·微光同行 tianbang4
- 写入 users.titles/title_expires/title_styles/shown_titles；新表 pet_weekly_titles；schema 2026-12-26e
- leaderboard LIMIT 20、weeklyTitle、weekly；Rank.tsx Top20 文案 + svip--tianbangX 徽章
- parseShown 增加 expires 过滤并更新全部 8 个 call sites（过期 weekly 称号会消失）
- components.css 四档新铭牌；BadgeStyle/BADGE_STYLES 加 4 个
- 设计稿 docs/pet-weekly-title-design.md + docs/design/pet-weekly-title-mockup.svg
- pets 测试 69 条

**天榜铭牌样式修正（2026-12-26）**

- 删掉旧 .svip--tianbang* 配色版 CSS
- 新增 WeeklyTitleBadge（Badge.tsx）+ .weekly-plaque 样式（组件：外框/内细线/云纹 wings/灵印方章/微字/榜首流光），Rank 与 TitleBadges 都走它
- 4 档 CSS 变量：--tb-border/text/seal 等

**兑换比例可调 + 铭牌预览（2026-12-26）**

- settings member_exchange_rate 默认 10；/store 返回 exchangeRate；/store/exchange 读设置
- 新 GET/POST /admin/exchange-rate（content:publish）；Products.tsx 顶部卡片改比例
- Store.tsx 全部动态 exchangeRate；Shop/Draw 链接去掉 1:10
- 新页 /admin/pet-title-preview（PetTitlePreview.tsx，用 WeeklyTitleBadge），Pet admin 顶部有 Link
- pets 测试 70 条

**随机事件编辑区折叠（2026-12-26）**

- RandomEventsEditor: openIdx state, header row (name/kind chip/weight/edit/delete) + body only when open; add 自动展开
- .pet-event-list / .pet-event-card__header / .pet-event-chip / __body CSS

**灵宠商店限购（2026-12-26）**

- pet_items + limit_enabled/limit_count；新表 pet_item_purchases；SCHEMA_VERSION f
- admin pet-items POST 支持 limitEnabled/limitCount（更新时 undefined 保留旧值）
- /pets/shop 带 bought/limitLeft；/pets/shop/buy 条件 UPSERT 限购（并发超限退积分）
- 后台 PetItemAdmin 勾选限购+数量；Shop 显示已购/剩余、售罄禁用、最多可买受剩余限制
- pets 测试 71 条

**修复天榜称号被回退默认铭牌（2026-12-26）**

- 根因：server app.ts BADGE_STYLES 白名单没有 tianbang1..4 → parseTitleStyles 把 titleStyles 过滤掉 → TitleBadges 用 kind 默认
- 修复：server BADGE_STYLES 加 tianbang1..4；测试加 /auth/me titleStyles 断言

**个人战力总榜 + 铭牌2/3档改色（2026-12-26）**

- /pets/leaderboard scope=personal（SUM(power) GROUP BY owner_id, top20, 返回 petCount）
- api petsLeaderboard 支持 personal union；Rank 新 tab，需跳过 petsQuestView
- CSS weekly-plaque--2 紫、--3 蓝；docs/SVG 同步
- pets 测试 72

**战力榜每人只取最强宠（2026-12-26）**

- scope=power SQL 加相关子查询 per owner 最强一只；ensurePetWeeklyTitles 同 SQL
- Rank 文案改；personal 榜不变
- pets 测试 73

**周榜口径变更重发称号（2026-12-26）**

- settings pet_weekly_settle 值改为 `${weekKey}|v2`（PET_WEEKLY_SETTLE_VERSION=2）
- 同周 resettle：按旧快照，title_expires 匹配时清 titles/styles/expires/shown → 删旧快照 → 按最强宠榜单重发
- pets 测试 74

**十连可单独放弃 + 灵宠图鉴（2026-12-26）**

- Draw.tsx: 新增 abandonOnly（只放弃，返 10%，todayKey same），batchbar 加「放弃本次结果」按钮/actions span
- 新 GET /pets/codex + api.petsCodex；新页面 src/pages/pets/Codex.tsx，App 路由 pets/codex，Pets 主页新入口卡片
- CSS: .pet-codex-*、.pet-draw-batchbar__actions
- pets 测试 75

**成长率 0.002→0.03 + 旧宠补差（2026-12-26）**

- DEFAULT_PET_CONFIG.level.growthRate 0.03
- ensurePetGrowthRebalance：读旧 growthRate，new=max(old, .03)，写配置；逐宠按级取整求 old/new 累计差加 atk/def/hp/intel 并重算 power；marker pet_growth_rebalance_v2；app ensureSchema 两个路径都调用
- pets 测试 76

**图鉴收集状态筛选（2026-12-26）**
- Codex.tsx: ownedFilter state ('all'|'owned'|'unowned') + Segmented；filter 先判 owned

**品种性别设定（2026-12-26）**

- pet_species.gender TEXT; SCHEMA_VERSION g；speciesView 返回 gender
- admin pet-species POST validation/save；admin Pets.tsx create + SpeciesEditForm 下拉
- rollSpec 优先 species.gender（合法值），否则随机
- pets 测试 77

**图鉴排序/灰罩、复活提示、事件防重复、经验加速、抽卡保底（2026-12-27）**

- Codex sort owned first; CSS grayscale unowned
- PetDetail dead block revive button; Battle dead link
- pet_event_log + randomEvents.cooldownMinutes 720; admin field; schema 2026-12-27a
- earlyExpBoost 3 + ensurePetExpBoostV3 migration
- pity config/state table/endpoints (/pets/pity/claim-random, claim-select), /pets/me pity, Draw pity card + sheet, admin PityEditor + SpeciesPoolPicker; api types
- docs/pet-gacha-pool-plan.md; pets tests 79

**保底交互 + 首页入口（2026-12-27）**

- autoClaimRandomPity in /pets/me -> pity.autoGranted；pets list includes autoPityPets；toasts in Draw/Pets/PetDetail
- Draw: remove claimPityRandom btn/fn；hint .pet-pity-hint under draw actions；self select card .pet-pity-pool with imageUrl
- NavBar actionClassName; Home 顶栏 two icons (heart+pets, bell+news) ; remove .home-pet-entry block
- pets tests 79

**保底历史累计清零（2026-12-27）**

- settings pet_pity_count_since 过滤 petPityTotalDraws（同时只统计 kind single/ten，排除 starter）
- ensurePetPityCountReset migration: set since=now, delete pet_pity_state; pet_pity_count_reset_v1
- pets 测试 80

**授权提交新品种（2026-12-27）**

- pet_species + base_level/submitted_by；pet_species_grants table；SCHEMA_VERSION 2026-12-28a
- admin /admin/pet-species-grants (GET/POST/DELETE) + /users，guard prefix /admin/pet-species already covers
- recipients: GET/POST /pets/species-submit (image base64, name/desc/rarity/gender/baseLevel); store via pickStorage key pet-species:<id>
- insertPet supports spec.level -> growth from level1..startLevel; rollSpec/rollSpecForPity set level
- UI: GrantAdd.tsx (upload form + my submissions), App route pets/grant-add, Pets home addGrantCount entry, admin Pets addgrant tab (PetSpeciesGrantAdmin)
- admin species forms baseLevel fields + admin POST support
- api types/methods added
- pets tests 81

**管理员管理他人灵宠（2026-12-31）**

- server: DELETE /admin/pets/:id -> delete pet, require isAdmin
- api.adminReleasePet; PetEditForm 加 useConfirm + revivePet (adminUpdatePet status alive) + releasePet 按钮
- admin list description 补管理员复活放生
- pets 测试 82
