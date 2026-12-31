# YACC 灵宠养成游戏 PRD

> 版本：v0.1 草稿（2026-12-25）
> 状态：玩法框架与规则已逐条确认；**数值为初版默认值，全部可在管理员后台修改**
> 关联：`HANDOFF.md`、`server/schema.ts`、`src/lib/api.ts`、`docs/vote-system-plan.md`

---

## 0. 一页速览

「灵宠」是嵌入 YACC 主站的**卡牌化文字养成 + 回合制文字战报**玩法（0 预算、无新服务、无新依赖）。

**抽灵宠 → 养灵宠 → 灵宠对战 → 上战力榜 / 封神榜**

| 项 | 约定 |
|---|---|
| 入口 | 「我的」→ 灵宠；**不占底栏 5 个标签** |
| 资格 | 仅认证成员（verified）能玩；其他登录用户/访客只读 |
| 货币 | 普通积分 `user_stats.points`（不动 `member_points`） |
| 技术 | React + D1（Cloudflare Pages Functions），复用现有缓存层 |
| 视觉 | 卡牌 + CSS 轻动效 + 文字战报；形象先占位，后续换正式外观 |
| 数值 | 全部在管理员后台可调（`pet_config`） |

## 1. 范围

### 1.1 第一版（MVP）

- 抽灵宠：单抽 / 十连选一
- 灵宠属性：昵称、性别、元素、级别、等级、经验、精力、心情、血量、智力、攻击、防御、战力、状态、形态
- 行动：冥想 / 修炼 / 探险
- 灵宠小窝（10 格）、积分扩位、放生
- 异步自动回合制对战 + 文字战报 + 死亡
- 灵宠战力榜 Top 10、灵宠封神榜
- 个人主页展示灵宠（1 只，可换可隐藏）
- 新手：免费首只 + 教学任务链（1 天内到 10 级）
- 管理员后台可调全部数值

### 1.2 本期不做（字段/结构预留）

- 神器、天赋
- 正式外观 / 立绘 → 已用「品种图片」实现（没有图的品种仍用元素字占位）
- 复活丹（死亡复活）
- 其它特殊状态
- 交易 / 转移 / 售卖
- 实时 PvP、观战

---

## 2. 已确认规则（决策记录）

| # | 问题 | 结论 |
|---|---|---|
| 1 | 游戏形态 | 卡牌化文字养成 + 轻量动效 + 回合制文字战报 |
| 2 | 积分口径 | 扣 `user_stats.points`，不动 `member_points` |
| 3 | 参与资格 | 仅认证成员（verified）；其余只读 |
| 4 | 抽取价格 | 单抽 **20** 分、十连 **180** 分 |
| 5 | 抽取概率 | 普通 **50%** / 稀有 **25%** / 史诗 **15%** / 传说 **7.5%** / 典藏 **2.5%** |
| 6 | 十连 | 出 10 张、只能选 **1** 张留下，其余 9 张消失；**保底至少 1 张史诗及以上** |
| 7 | 灵宠数量 | 开局只有 1 只；第一只到 **10 级**开「灵宠小窝」，共 **10 格**（含第一只）；开窝默认解锁 1 格，其余用积分兑换；有空格才能抽；**可放生**腾位置 |
| 8 | 元素 | 7 系：金木水火土 + 光 + 暗；五行相克、光暗互克；克制方伤害 **+10%**；抽取等概率 |
| 9 | 行动 | 冥想（涨智力）、修炼（涨攻/防）、探险（经验 / 随机事件） |
| 10 | 精力 | 初始 **100**，每日 0 点回满；不足不能行动 |
| 11 | 心情 | 5 档，每日随机（倾向好），影响行动产出 |
| 12 | 等级经验 | 升级经验 = **当前等级 × 100**；等级上限 普通 150 / 稀有 280 / 史诗 520 / 传说 1314 / 典藏 不限 |
| 13 | 战力公式 | `√(攻击×防御) + 血量×0.05 + 智力×0.5`（后续 + 神器 + 天赋） |
| 14 | 形态 | 幼年体 → 成年体(120) → 完全体(520) → 超级体(1000，传说+) → 半神体(1314) → 全神体(1520，典藏) → 超神体(2778，典藏) |
| 15 | 封神 | 等级 ≥ 1000 且 战力 ≥ 1888888 且 形态到「超级体」→ 自动封神；战力线后台可改 |
| 16 | 战力榜 | 全服灵宠按战力 Top 10 |
| 17 | 对战 | 异步自动回合制；在他主页发起、无需同意；胜者得经验+积分；败方该灵宠死亡；每日限次；同一对手每天 1 次；被挑战方收通知 |
| 18 | 主页展示 | 每人 1 只「展示灵宠」，可随时切换，可隐藏；他人从卡片直接挑战 |
| 19 | 新手 | 首次进入免费领第一只（级别按概率随机）；任务链 7 项合计 **4500 经验** → 1 天内到 10 级、开小窝 |
| 21 | 预置品种池（2026-12-25 晚） | 预置 **400** 个品种并按稀有度分池：普通 200 / 稀有 100 / 史诗 60 / 传说 40；`pet_species.rarity` 可选（空 = 不限级别）；抽卡时**优先**同级别专属池，其次用「不限」池；典藏池留空，由管理员自制 |
| 20 | 品种 / 图片外观 | 每条灵宠带一个「品种」；品种**只定外观 + 默认名字，不绑元素、不绑稀有度**；管理员可增删改、上传图片（≤1MB，JPG/PNG/WebP）；抽卡时从启用品种里随机取一个；没有图时退回元素字占位 |

---

## 3. 玩法详设

### 3.1 主循环

```
认证成员首次进入
  → 免费领取第一只灵宠
  → 新手任务链（合计 4500 经验）→ 10 级 → 开放「灵宠小窝」
  → 花积分抽取（单抽 / 十连选一）
  → 行动养属性（冥想 / 修炼 / 探险，耗精力，每日回满）
  → 在别人主页挑战其展示灵宠 → 胜者奖励 / 败者死亡
  → 灵宠战力榜 Top 10 / 灵宠封神榜
```

### 3.2 灵宠属性

| 字段 | 说明 |
|---|---|
| 昵称 | 抽取时随机生成（品种名）；**玩家不能自由改名**——改名要走后续的「改名卡」道具（当前不做这个道具）；管理员可在后台改 |
| 性别 | 雌 / 雄 / 中性，各 1/3 随机 |
| 元素 | 7 系，等概率随机 |
| 级别 | 普通 / 稀有 / 史诗 / 传说 / 典藏 |
| 形态 | 由等级 + 稀有度派生（见 3.5），非独立存储 |
| 等级 | 1 起，上限按级别 |
| 经验 | 升级用；满 `等级×100` 升级，多余经验结转 |
| 精力 | 初始 100，上限随等级小幅成长；每日 0 点回满 |
| 心情 | 5 档，每日 0 点随机刷新 |
| 血量 | 初始按稀有度随机；升级成长 |
| 智力 | **只靠行动增长**（冥想），升级不涨 |
| 攻击 | 初始按稀有度随机；升级成长 |
| 防御 | 同攻击 |
| 战力 | 公式派生，落库存一份（用于榜单排序） |
| 状态 | `alive`（正常）/ `dead`（死亡） |
| 神器、天赋 | **预留字段**，本期不实现 |
| 外观 | 本期占位（元素符号 + 稀有度配色 + 种子纹样），后续替换 |

### 3.3 初始数值与战力公式

**战力 = √(攻击 × 防御) + 血量 × 0.05 + 智力 × 0.5**（+ 神器 + 天赋 后续）

每档的四维在区间内独立随机，得出来的初始战力落在对应战力带内：

| 级别 | 攻击 | 防御 | 血量 | 智力 | 算得初始战力 | 目标战力带 |
|---|---|---|---|---|---|---|
| 普通 | 100–1100 | 100–900 | 500–13000 | 50–400 | 150–1845 | 150–1888 |
| 稀有 | 2000–4400 | 1500–4000 | 12000–70000 | 1112–2300 | 2888–8845 | 2888–8888 |
| 史诗 | 5500–7500 | 4000–5500 | 90000–130000 | 3400–4000 | 10890–14923 | 10888–15288 |
| 传说 | 16000–25000 | 12000–18000 | 250000–600000 | 6000–14000 | 29356–58213 | 28888–58888 |
| 典藏 | 40000–72000 | 30000–55000 | 900000–2000000 | 20000–50000 | 89641–187929 | 88888–188888 |

**元素相克**

- 五行：金 → 木 → 土 → 水 → 火 → 金
- 光 ↔ 暗（互克）
- 对战里克制方伤害 ×1.1；其余 ×1

### 3.4 抽取

**资格**：认证成员；有空格（未开窝时只有第一只，等于满）。

**价格（默认，可调）**：单抽 20 积分；十连 180 积分。

**概率（默认，可调）**：普通 50% / 稀有 25% / 史诗 15% / 传说 7.5% / 典藏 2.5%（合计 100%）。

**十连保底（默认开启）**：10 张里若没有「史诗及以上」，把最后一张强制替换为史诗及以上（按 史诗 15 : 传说 7.5 : 典藏 2.5 的权重重抽）。

**十连选一**

1. 服务端一次生成 10 张卡，写入 `pet_batches`（status = pending）
2. 前端展示 10 张，玩家**只能选 1 张**
3. 选中 → 成为自己的灵宠，其余 9 张消失；batch → chosen
4. 没选就退出：结果仍在（可回来继续选）；**只能选一次**
5. 单选 → 直接成为灵宠

**免费首只（starter）**：认证成员第一次进入时**免费**领取，级别按上面概率随机；只能领一次。

**扣分与失败**：先校验资格/空位，再原子扣分；失败必须回滚。每次扣分写 `pet_point_ledger` 流水。
**概率公示**：抽取页必须展示当前各级概率与价格。

**不可抽的情况**：未认证、积分不足、没有空位、未领首只（需先领首只）。

### 3.5 等级、经验、形态

- **升级所需经验 = 当前等级 × 100**（1→2 100，2→3 200 … 9→10 900，到 10 级累计 4500）
- **等级上限**：普通 150 / 稀有 280 / 史诗 520 / 传说 1314 / 典藏 无上限
- **形态**（按等级自动切换）：

| 形态 | 到达等级 | 限制 |
|---|---|---|
| 幼年体 | 1（默认） | — |
| 成年体 | 120 | — |
| 完全体 | 520 | — |
| 超级体 | 1000 | 传说及以上 |
| 半神体 | 1314 | — |
| 全神体 | 1520 | 典藏 |
| 超神体 | 2778 | 典藏 |

（与等级上限自洽：普通/稀有到成年体，史诗到完全体，传说上限刚好半神体，典藏走到超神体。）

**每级成长（初版默认、可调）**

- 攻击、防御、血量：`round(出生值 × 0.2% × (1 + 当前等级 / 100))`
- 精力上限：`+random(1, 2)`
- 智力：**不随升级增长**
- 「出生值」= 出生时的四维（存 `base_atk/base_def/base_hp/base_intel`）
- 成长随等级升高而变大（公式里的 `1 + 等级/100`）

> 模拟参考：按 0.2% 系数，典藏 Lv1000 中位战力约 180 万（贴近 1888888 封神线）；传说 Lv1314 约 90 万，需靠后续神器/天赋或上调系数。系数后台可调，上线前用模拟脚本复核。

### 3.6 行动、精力、心情

| 行动 | 耗精力 | 冷却 | 效果（默认） |
|---|---|---|---|
| 冥想 | 10 | 10 分钟 | 智力 `+(1~3)×(1+等级/100)`（取整）；经验 `等级×10` |
| 修炼 | 15 | 10 分钟 | 攻击或防御（各 50%）`+(1~2)×(1+等级/100)`；经验 `等级×10` |
| 探险 | 20 | 60 分钟 | 经验 `等级×15`；再掷随机事件 |

**探险随机事件（默认）**：70% 无事（只有经验）／20% 小发现（随机一项属性 +1~2，随等级缩放）／8% 意外（心情降 1 档）／2% 奇遇（经验 ×2）。

**精力**

- 初始 100（`energy_max` 起步 100，随等级成长）
- **每日 0 点（北京时间）回满到上限**
- 精力不足 → 不能行动
- 每次行动先扣精力（原子 `WHERE energy >= 花费`）

**心情**

- 5 档：极好 / 好 / 一般 / 差 / 很差
- 每日 0 点随机刷新，分布默认：极好 15% / 好 35% / 一般 30% / 差 15% / 很差 5%（倾向好）
- 行动产出（经验、属性）乘数：极好 1.15 / 好 1.08 / 一般 1.00 / 差 0.92 / 很差 0.85

**冷却**：按「灵宠 + 行动」维度，看 `pet_actions` 最近一次时间。

### 3.7 灵宠小窝

- 新玩家只有 1 只灵宠（免费首只）。
- **第一只灵宠达到 10 级 → 开放灵宠小窝**（建 `pet_rooms`，`slots_unlocked = 1`）。
- 小窝**最多 10 格**（含第一只）。
- 解锁第 n 格（n = 2..10）要花积分，默认 `100 × (n−1)`：2 格 100、3 格 200 … 10 格 900。
- 抽卡前检查空位：`拥有数 < slots_unlocked`；否则不能抽（提示去解锁或放生）。
- **未开窝（第一只 < 10 级）不能抽第二只**。
- **放生**：任意灵宠 → 二次确认 → 永久删除、空出位置；默认不返还。被放生的若是展示灵宠，同时清掉展示。

### 3.8 对战

- **入口**：他人主页 → 展示灵宠卡 → 「挑战」。
- **条件**：双方都是认证成员；攻击方灵宠存活；防守方展示灵宠存活；不能打自己。
- **无需对方同意或在线**（异步）。
- **结算（服务端一次算完）**：
  - 先手：智力高者；相等随机
  - 每回合伤害 = `max(1, round((攻击 − 防御×0.5) × 相克系数 × random(0.9~1.1)))`
  - 相克系数：克制 ×1.1，否则 ×1
  - 血量 ≤ 0 结束；**50 回合**仍未分胜负 → 剩余血量百分比高者胜
  - 结果和回合日志写入 `pet_battles`
- **奖励（默认）**：胜者灵宠经验 `+对手等级×10`，主人积分 `+2`。
- **限制（默认）**：每天最多发起 **5** 场；**同一对手每天 1 次**。
- **死亡**：败方该灵宠 `status = dead` → 不能行动、不能出战；不消失（复活丹后续做）。
- **通知**：被挑战方收到一条消息（`notifications`，类型 `pet_battle`）。
- **战报**：双方都能查看（`GET /pets/battles/:id`）。

### 3.9 封神与榜单

- **封神条件（三条同时满足，自动封神）**：
  - 等级 ≥ **1000**
  - 战力 ≥ **1888888**（后台可改）
  - 形态到「超级体」
- 达标即 `deified_at = now`（只记一次）；灵宠名旁带「神」标识
- **战力榜**：全服灵宠按战力从高到低 **Top 10**
- **封神榜**：所有封神灵宠，按**封神时间**先后排
- 每条展示：名次 / 灵宠名 / 主人 / 等级 / 战力（封神榜另有封神时间）
- 榜单所有人可看；封神后仍可正常对战

### 3.10 个人主页展示

- 每位玩家最多设 **1 只**「展示灵宠」（默认第一只）
- 展示卡片：灵宠名、级别、形态、元素、等级、战力
- 主人可在灵宠详情页随时切换 / 关闭展示（隐私开关）
- 他人从卡片直接「挑战」（未认证 / 不可战时按钮置灰）
- 战力榜、封神榜可点进主人主页

### 3.12 品种与图片外观（2026-12-25 补充）

- **品种** = 外观 + 默认名字的载体，不绑定元素、不绑定稀有度。
  - 抽到一只灵宠时，从「启用中」的品种里随机取一个（等概率）
  - 品种名 → 该灵宠的默认昵称（**玩家不能自由改名**，改名需要后续的「改名卡」道具）；品种图 → 该灵宠的形象
  - 没有启用中的品种时，沿用旧逻辑（元素随机名 + 元素字占位）
  - 某品种被停用后，新抽卡不会抽到它；已拥有的不受影响
- 图片：`POST /admin/pet-species/:id/image`（base64），存 `file_blobs`（key = `pet-species:{id}`），
  读取 `GET /api/pet-species/:id/image`；≤1MB，JPG/PNG/WebP，建议 1:1 方图。
- 所有显示灵宠的地方（卡片 / 详情头图 / 榜单 / 他人主页 / 十连选卡）统一用 `<PetArt>`：
  有图显示 `<img>`，没有图或加载失败就退回元素字占位。
- 管理后台 `/admin/pets` 的「品种管理」：新增品种（名字 + 简介）、上传/删除图片、启用/停用、删除（有灵宠在用不能删）。

数据表：

| 表 | 字段 |
|---|---|
| `pet_species` | `id` PK、`name`、`image_key`（后台上传）、`image_url`（静态图）、`rarity`（可空=不限）、`description`、`active`、`sort`、`created_at`、`updated_at` |
| `pets` 新增 | `species_id`（可空，旧灵宠为 NULL → 显示元素字占位） |

接口：`GET /admin/pet-species`、`POST /admin/pet-species`（新增 / 传 id 则更新）、
`POST /admin/pet-species/:id/image`、`DELETE /admin/pet-species/:id/image`、`DELETE /admin/pet-species/:id`、
`GET /api/pet-species/:id/image`（公开）。管理权限 `content:publish`。

### 3.13 预置品种池（400 个，2026-12-25 晚）

按需求方要求：**预置 400 个普通到传说的品种和图片，保证游戏能直接运转；典藏留给管理员自己做。**

| 稀有度 | 数量 | id 范围 |
|---|---|---|
| 普通 common | 200 | c001–c200 |
| 稀有 rare | 100 | r001–r100 |
| 史诗 epic | 60 | e001–e060 |
| 传说 legend | 40 | l001–l040 |
| 典藏 collection | 0 | 留给管理员自制 |

- 种子数据：`server/petSpeciesSeed.ts`（由 `scripts/gen-pet-species.py` 生成，可重跑）
- 图片：`public/pet-art/<id>.svg`，400 张 200×200 的矢量灵宠形象
  - **卡通动物全身像（不是头像）**：按动物类别画不同造型 —— 走兽（身体+四肢+尾巴/耳朵）、鸟（喙+翅膀+尾羽）、鱼（鳍+尾）、龟（壳）、蟹（钳）、蝶/蜂/萤（翅膀+触角）、蛙（鼓眼）
  - 走兽还按动物细分：兔长耳、鹿角、羊角、熊圆耳、狮鬃毛、虎纹、豹斑点、狐狼大尾巴……
  - 史诗带闪粉，传说带皇冠 + 光环 + 角（神话兽）/ 羽冠（神鸟）
  - 名字 = 前缀（星/月/霜…）× 动物（狐/兔/猫…），传说带「王」后缀；400 个不重名
  - 透明底；界面上给 78px（卡片）/ 104px（详情）/ 44px（榜单）展示，不套圆形底
- **稀有度归属**：`pet_species.rarity` 可选字段
  - 抽到某个稀有度后：**优先从 `rarity == 该级别` 的品种里抽**；该池为空则退回「不限（rarity 为空）」的品种；都没有才退回元素字占位 + 随机名字
  - 管理后台新建品种时可选稀有度归属，列表里也能随时改（普通/稀有/史诗/传说/典藏/不限）
- **自动种子**：首次请求（`ensurePetSpeciesSeed`，在 `ensureSchema` 里）把 400 个品种 `INSERT OR IGNORE` 进 `pet_species`，并在 `settings` 写 `pet_species_seed`（当前版本 '2'）；管理员改过的品种不会被覆盖
- `SCHEMA_VERSION = 2026-12-25c`

### 3.11 新手引导与任务链

**首只**：认证成员首次进入 → 免费领取第一只灵宠（级别按常规概率随机）。只能领一次。

**新手任务链（7 项，合计 4500 经验 = 1→10 级）**：

| key | 条件 | 经验 |
|---|---|---|
| starter | 领取第一只灵宠 | 300 |
| meditate | 冥想 2 次 | 500 |
| train | 修炼 2 次 | 500 |
| explore | 探险 2 次 | 700 |
| view_power_rank | 查看灵宠战力榜 | 200 |
| view_deify_rank | 查看灵宠封神榜 | 200 |
| first_battle | 首次对战 | 2100 |
| **合计** | | **4500** |

- **耗精力**：冥想 2×10 + 修炼 2×15 + 探险 2×20 = **90 ≤ 首日 100**，一天能做完
- 完成即自动发经验（不用手动领），全部发给第一只灵宠
- 「首次对战」：教学提供一位**试炼对手（NPC，弱）**，不依赖其他玩家，保证当天能完成
- 到 10 级 → 开放小窝
- 新手任务完成后，进入正常「花积分抽取」循环

> 注：这版把上一轮的「×3」调成「×2」，因为 ×3 需要 135 精力，超出每天 100，一天做不完（与「1 天到 10 级」冲突）。

---

## 4. 与主站的对接

### 4.1 页面与入口

| 位置 | 改动 |
|---|---|
| `src/pages/Me.tsx` | 「消息与创作」/「收藏」分组附近加一行「灵宠系统」→ `/pets` |
| `src/pages/UserProfile.tsx` | 加「展示灵宠」卡片区块 |
| `src/App.tsx` | 懒加载新路由 |
| `src/pages/admin/Pets.tsx` | 管理员配置页 → `/admin/pets` |
| 底栏 | **不动**：仍固定 5 个标签（主页 / 成员 / 论坛 / 作品 / 我的） |

**新路由（草案）**

| 路径 | 页面 |
|---|---|
| `/pets` | 灵宠主页：我的灵宠列表 + 小窝 + 抽取入口 + 榜单入口 + 任务进度 |
| `/pets/draw` | 抽取页（单抽 / 十连选一，概率公示） |
| `/pets/:id` | 灵宠详情（属性、行动、展示、放生、战报） |
| `/pets/rank` | 战力榜 / 封神榜 |
| `/pets/battle/:id` | 战报页 |
| `/admin/pets` | 管理员配置 |

### 4.2 前端

- 新页面放 `src/pages/pets/`
- 接口调用统一走 `src/lib/api.ts`（复用内存缓存 + 本地持久缓存 + 并发合并；写后按路径失效）
- 遵循现有 UI 组件（`NavBar`、`Sheet`、`useConfirm`、`EmptyState` 等）
- 动效只用 CSS；遵守 `prefers-reduced-motion` 与站内「老设备性能模式」
- 灵宠占位形象：元素符号 + 稀有度配色 + 由 id 派生的种子纹样；无需图片资源

### 4.3 积分

- 扣 `user_stats.points`
- 新增 `pet_point_ledger` 记录与灵宠相关的积分流水（抽卡支出、对战奖励）
- 扣分原子化：`UPDATE user_stats SET points = points - ? WHERE user_id = ? AND points >= ?`，检查 `changes`

### 4.4 权限

- 写操作：`verified`（与书架/互动一致）
- 管理端：`content:publish`（与商品/任务同权限）
- 读：所有人（包括未登录）

### 4.5 通知

- 复用 `notifications`；新增类型 `pet_battle`
- 内容：`XXX 的灵宠 挑战了你的 灵宠名`，带链接到战报

### 4.6 缓存

- 榜单、主页展示灵宠可短缓存；写操作后按路径失效
- 抽卡、行动、对战等写操作**不缓存**

---

## 5. 数据模型（D1，新增；需升级 SCHEMA_VERSION）

> 只列新增表；不改旧表结构。字段名以落地时为准。

### `pets`

| 列 | 说明 |
|---|---|
| `id` | PK |
| `owner_id` | 主人 user id |
| `name` | 昵称 |
| `gender` | `female` / `male` / `neutral` |
| `element` | `metal` / `wood` / `water` / `fire` / `earth` / `light` / `dark` |
| `rarity` | `common` / `rare` / `epic` / `legend` / `collection` |
| `level` | 等级，默认 1 |
| `exp` | 当前经验 |
| `atk` / `def` / `hp` / `intel` | 四维 |
| `energy` / `energy_max` | 当前 / 上限精力（初始 100） |
| `mood` | 心情档 |
| `status` | `alive` / `dead` |
| `power` | 战力（冗余存，榜单排序用；每次数值变化时重算） |
| `base_atk` / `base_def` / `base_hp` / `base_intel` | 出生四维（成长计算用） |
| `deified_at` | 封神时间（可为 NULL） |
| `artifact` | 预留 |
| `talents` | 预留，默认 `'[]'` |
| `shown` | 是否设为展示（或另建表） |
| `daily_date` | 最近一次每日刷新日期（北京时间 `YYYY-MM-DD`） |
| `created_at` / `updated_at` | |

索引：`owner_id`、`power DESC`、`deified_at`。

### `pet_rooms`

`user_id` PK、`slots_unlocked`（默认 1）、`opened_at`、`updated_at`。第一只到 10 级时创建。

### `pet_batches`（十连待选）

`id` PK、`user_id`、`items`（JSON：10 张卡的初始数值）、`status`（`pending` / `chosen` / `expired`）、`chosen_index`、`chosen_pet_id`、`created_at`、`expires_at`。

### `pet_draws`（抽卡流水）

`id`、`user_id`、`batch_id`、`kind`（`single` / `ten` / `starter`）、`rarity`、`cost`、`created_at`。

### `pet_actions`（行动记录）

`id`、`pet_id`、`user_id`、`kind`（`meditate` / `train` / `explore`）、`gains`（JSON）、`created_at`。
索引：`(pet_id, kind, created_at)` —— 冷却判断用。

### `pet_battles`（对战记录）

`id`、`attacker_user_id`、`defender_user_id`、`attacker_pet_id`、`defender_pet_id`、`winner_side`（`attacker` / `defender`）、`log`（JSON 回合战报）、`reward`（JSON）、`created_at`。

### `pet_quests`（新手任务）

`user_id`、`quest_key`、`progress`、`completed_at`；PK `(user_id, quest_key)`。

### `pet_point_ledger`（积分流水）

`id`、`user_id`、`delta`（正负）、`kind`（`draw` / `battle_reward` / …）、`ref`、`created_at`。

### 配置

复用 `settings` 表，key = `pet_config`，value = JSON（见第 7 节）。首次读取时写入默认值。

---

## 6. 接口清单（草案，前缀 `/api`）

### 读（所有人）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/pets/leaderboard?scope=power` | 战力榜 Top 10 |
| GET | `/pets/leaderboard?scope=deify` | 封神榜 |
| GET | `/pets/profile/:uid` | 某用户主页展示灵宠 |
| GET | `/pets/battles/:id` | 战报（双方可看） |

### 需登录（写需 verified）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/pets/me` | 我的小窝、灵宠列表、任务、待选批次、当前配置 |
| POST | `/pets/starter` | 领取免费首只（仅一次） |
| POST | `/pets/draw` | `{mode:'single'\|'ten'}` → 扣分，返回结果/batch |
| POST | `/pets/draw/choose` | `{batchId, index}` 十连选一 |
| POST | `/pets/:id/action` | `{kind}` 冥想/修炼/探险 |
| POST | `/pets/:id/rename` | ⛔ 已关闭：玩家改名需要「改名卡」道具（后续再做） |
| POST | `/pets/:id/display` | 设为展示 / 取消 |
| POST | `/pets/:id/release` | 放生 |
| POST | `/pets/slots/unlock` | 解锁下一格（扣积分） |
| POST | `/pets/:id/battle` | `{targetPetId}` 发起对战 |
| POST | `/pets/quests/view` | 标记「查看了某个榜」（view_power_rank / view_deify_rank） |

### 管理端（`content:publish`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/pets/config` | 读配置（含默认值） |
| POST | `/admin/pets/config` | 改配置（校验合法范围） |
| GET | `/admin/pets` | 灵宠列表（分页 / 搜索） |
| POST | `/admin/pets/:id` | 手动调整（如改状态、补发） |

---

## 7. 管理员后台可调配置（`pet_config`）

全部数值类字段都要在这里，`GET/POST /api/admin/pets/config`：

```
{
  "gacha": {
    "singleCost": 20,
    "tenCost": 180,
    "rates": { "common": 0.5, "rare": 0.25, "epic": 0.15, "legend": 0.075, "collection": 0.025 },
    "tenPity": "epic"            // 十连保底最低级别；null 关闭
  },
  "level": {
    "expPerLevel": 100,          // 升级经验 = 等级 × 100
    "caps": { "common": 150, "rare": 280, "epic": 520, "legend": 1314, "collection": 0 },
    "growthRate": 0.002          // 每级成长系数
  },
  "forms": { "adult": 120, "complete": 520, "super": 1000, "demi": 1314, "full": 1520, "over": 2778 },
  "stats": { "initialRanges": { ...按稀有度... } },
  "power": { "atkDefWeight": 1, "hpWeight": 0.05, "intelWeight": 0.5 },
  "elements": { "counterBonus": 0.1, "cycle": ["metal","wood","earth","water","fire"], "opposed": ["light","dark"] },
  "actions": {
    "meditate": { "energy": 10, "cooldownSec": 600, "intelMin": 1, "intelMax": 3, "expMul": 10 },
    "train":    { "energy": 15, "cooldownSec": 600, "atkMin": 1, "atkMax": 2, "expMul": 10 },
    "explore":  { "energy": 20, "cooldownSec": 3600, "expMul": 15, "events": [...] }
  },
  "energy": { "initial": 100, "dailyResetHour": 0 },
  "mood": { "weights": { ... }, "multipliers": { ... } },
  "slots": { "max": 10, "unlockCost": [0, 0, 100, 200, 300, 400, 500, 600, 700, 800, 900] },
  "battle": { "dailyLimit": 5, "sameOpponentPerDay": 1, "maxRounds": 50,
              "defenseFactor": 0.5, "randMin": 0.9, "randMax": 1.1,
              "winExpMul": 10, "winPoints": 2 },
  "deify": { "minLevel": 1000, "minPower": 1888888 },
  "starter": { "free": true },
  "quests": [ { "key": "starter", "exp": 300 }, ... 7 项 ... ],
  "naming": { "maxLength": 12 }
}
```

> 以上只是结构示意。落地时把「可按级别分开的值」「数值表」做成数组/对象；后台表单要能改。

---

## 8. 前端页面与交互

1. **`/pets` 灵宠主页** — 我的灵宠（卡牌列表）、小窝状态（已解锁几格 / 解锁按钮）、抽取入口、榜单入口、新手任务进度条
2. **`/pets/draw` 抽取页** — 单抽 / 十连按钮、价格与概率公示、抽卡翻牌动效、十连 10 选 1 界面（选后其余消失）、待选恢复
3. **`/pets/:id` 灵宠详情** — 四维/战力/形态/等级/经验条/精力条/心情；行动按钮（含冷却倒计时）；设为展示；放生（二次确认）
4. **`/pets/rank`** — 战力榜 Top 10、封神榜
5. **`/pets/battle/:id` 战报** — 双方名字、逐回合文字战报、结果、奖励
6. **`/admin/pets`** — 配置表单（分组：抽卡、等级、行动、对战、封神、槽位、任务）
7. **个人主页** — 「展示灵宠」卡片 + 挑战入口

**占位视觉**：稀有度配色（普通灰 / 稀有蓝 / 史诗紫 / 传说橙 / 典藏红金）、元素符号、由 id 派生的种子纹样；不使用图片资源。

---

## 9. 安全与一致性

- 随机数、概率、战斗结算、扣分、冷却、资格**全部服务端判定**；前端只展示
- 扣积分：一条 `UPDATE ... WHERE points >= ?`，检查 `changes`，不足即拒
- 抽卡：先校验空位 → 扣分 → 写结果；任一步失败要回滚（D1 batch 或补偿）
- 十连选一：`UPDATE pet_batches SET status='chosen' WHERE id=? AND status='pending'`，检查 `changes`，防重复选
- 行动：`UPDATE pets SET energy = energy - ? WHERE id=? AND energy >= ?`，检查 `changes`；冷却查 `pet_actions`
- 所有 pets 查询都要带 `owner_id = me.id`，防越权
- 每日重置（精力/心情）：按北京时间日期懒加载，进 `/pets` 或首次操作时校验 `daily_date`
- 封神：任何数值变化后检查条件，达标写 `deified_at`（`WHERE deified_at IS NULL`）

---

## 10. 测试与验收

**API 测试（新增 `tests/api/pets.test.ts`）**

- 概率表合计 100；抽取结果级别分布（桩随机数）
- 十连保底生效；十连选一后其余消失；重复选被拒
- 扣分：余额不足拒绝；并发扣分不超扣；流水记录
- 空位：满了不能抽；未开窝不能抽第二只；解锁扣分
- 行动：精力不足拒绝；冷却拒绝；经验/属性按公式增长；升级掉经验、形态切换
- 对战：结算正确；败者死亡；奖励到账；每日限制 / 同对手限制；战报
- 封神：三条门槛都满足才封神；封神榜 / 战力榜排序
- 权限：未认证写被拒；管理员配置权限
- 新手：免费首只只领一次；任务链合计 4500 → 到 10 级；一天内可完成

**集成测试**：灵宠主页、抽取页、详情页、榜、战报、个人主页卡片渲染
**回归**：既有 278+ 测试全通过（`node node_modules/vitest/vitest.mjs run --pool=forks --poolOptions.forks.singleFork=true tests/api tests/integration`）
**构建**：`node node_modules/vite/bin/vite.js build` 通过

---

## 11. 实施阶段

| 阶段 | 内容 | 产出 |
|---|---|---|
| 0 | PRD 定稿（本文件） | 待确认 |
| 1 | 数据模型 + 配置 + 抽卡接口 + 测试 | schema / `pet_config` / `/pets/draw` 等 |
| 2 | 灵宠详情 + 行动 + 升级 + 形态 | 养成闭环 |
| 3 | 小窝 / 放生 / 积分扩位 | |
| 4 | 对战 + 战报 + 死亡 + 通知 | |
| 5 | 战力榜 + 封神榜 + 封神 | |
| 6 | 个人主页展示 + 新手任务链 + 试炼对手 | |
| 7 | 管理后台 + 全量测试 + 构建 + 上线 | |

---

## 12. 风险

1. **积分经济**：现收入 登录10 / 发帖5 / 浏览3 / 评论3×5 —— 抽取 20/180 + 扩位 100~900，定价必须与收入匹配
2. **概率透明**：抽取页公示概率，避免暗箱
3. **并发**：抽卡、行动、选一、扩位都要原子化防超扣 / 重复
4. **死亡体验**：败者死亡、复活丹还没做 → 第一版死亡只能等后续；要有心理预期
5. **D1 / 性能**：榜单限量、可缓存；控制写入量
6. **数值膨胀**：等级上限很高（1314 / 无穷），成长公式与封神门槛需要上线后按数据调
7. **旧设备**：以文字/CSS 为主，遵守性能模式

## 13. 待确认 / 初版默认值（开发前请确认）

- 扩位价（默认 `100 × (n−1)`）、对战奖励（胜者 `等级×10` 经验 + 2 积分）、每日 5 场 / 同对手 1 次
- 心情分布与乘数、行为经验与属性增益、成长系数 0.2%
- 昵称：随机名（品种名），**玩家不可自由改名**（后续加「改名卡」道具），管理员可在后台改
- 新手任务链「×2」调整（原 ×3 耗 135 精力，一天做不完）
- 新手「首次对战」用试炼对手（NPC）保证当天完成
- 封神门槛：等级 1000 + 战力 1888888 + 超级体（已定）
- 灵宠名字/玩法名（暂用「灵宠 / 灵宠系统」）

---

## 14. 管理员展开调整灵宠细节数值（2026-12-25 追加）

**入口**：`/admin/pets` → 「全服灵宠」列表 → 每行「展开调整」。

- 列表支持**搜索**（灵宠名 / 主人名 / 主人 UID）与**分页**（每页 20，返回 total）
- 展开后是一张表单，可改：
  - 名字、性别、元素、稀有度、品种
  - 等级、经验、攻击、防御、血量、智力
  - 当前精力、精力上限、心情、状态（正常 / 死亡）
  - 成长基准（baseAtk / baseDef / baseHp / baseIntel）
  - 「设为展示灵宠」（会自动清掉同主人其它灵宠的展示）
  - 「已封神」开关
- 保存 = `POST /api/admin/pets/:id`，**只改传了的字段**；服务端校验：
  - 等级不能超过该稀有度上限；稀有度 / 元素 / 性别 / 心情 / 状态 必须是合法值
  - 精力会自动夹到 `0..energyMax`；energyMax 至少 1
  - **战力按公式自动重算**（不允许手填）
  - 数值达标会自动封神（deifiedAt 为空且条件满足时）
  - 升到 10 级会自动尝试开灵宠小窝（maybeOpenRoom）
  - 改品种时校验 speciesId 存在；留空 = 无品种（元素字占位）
- 权限：管理员（`/admin/*` 的 isAdmin 门槛）；`/admin/pets` 列表只读所有灵宠


## 15. 玩家不能自由改名（2026-12-26）

- 姓名 = 抽取时品种给的默认昵称；**玩家端不再提供改名入口**
- `/pets/:id` 的「改名」输入框已移除，只留一行提示「需要『改名卡』（后续开放）」
- `POST /api/pets/:id/rename` 保留路由但直接拒绝：`改名需要使用「改名卡」，该道具还没开放`（400）
- 「改名卡」道具本期**不做**（后续加：消耗道具后调用改名）
- 管理员仍可在 `/admin/pets` 的展开表单里改名字


## 16. 2026-12-26 小改（改名 / 入口 / 典藏品种全内容）

- 「灵宠乐园」统一更名 **「灵宠系统」**（Me 入口、灵宠主页欢迎语、离线文案等）
- Me 页入口**去掉介绍小字**（只留 `灵宠系统` 一行）
- **主页**（Home）Hero 下方新增「灵宠系统」入口卡片（→ `/pets`）
- 后台「品种管理」增强：
  - 新增品种时可填 名字 / 简介 / 稀有度（含「典藏」）/ 排序，**并可直接选一张图片上传**（≤1MB）
  - 每个品种「**编辑全部内容**」：名字、简介、稀有度、排序；图片仍可单独上传/删除
  - 新增典藏流程：稀有度选「典藏」→ 写名字/简介/排序 → 选图 → 新增
- 管理员对单只灵宠的「展开调整」细节数值保持不变（等级/经验/四维/精力/心情/状态/成长基准/品种/展示/封神）

## 17. UI 优化（2026-12-26）

- 灵宠主页：
  - 钱包条改为柔光渐变「我的积分 / 灵宠小窝（已用/已解锁）+ 去抽取 →」
  - 灵宠卡片：稀有度底光 + 顶部色条、左上 `Lv.x` 角标、经验条、战力加粗
  - 小窝显示 10 个格子圆点（已解锁点亮）
  - 新手任务：勾选圈 + 进度条 + 经验徽标
  - 两个榜单入口：封神榜带 `?scope=deify`，直接落到对应 tab
- 抽取页：单抽 / 十连改成两张「召唤卡」（十连是渐变主按钮，带保底提示）
- 详情页：hero 用稀有度渐变底 + 大图投影、战力/名字加大；四维数字加重
- 榜单：前三名加 podium 底色（金/银/铜）
- 无图片时仍回退元素字；深色模式沿用站点变量

## 18. 修复：查看战力榜 / 封神榜 不完成任务（2026-12-26）

原因：查看榜单原来靠 `GET /pets/leaderboard` 顺带 `bumpQuest`，但前端的 `api.call` 对 GET 有缓存
（榜单 ttl 30s、/pets/me 默认缓存）；缓存命中时请求根本没到服务端，或任务状态显示旧数据。

修复：
- 新增 `POST /api/pets/quests/view` `{scope:'power'|'deify'}` → `bumpQuest(view_power_rank|view_deify_rank)`
- `src/pages/pets/Rank.tsx` 进入榜单（含切 tab）时，**已认证用户先 POST 这个接口**再拉榜单；
  POST 会清掉 GET 的内存缓存，回到 `/pets` 后新手任务状态会是新的
- 原 GET 里的 bump 保留（重复调用幂等，不会重复发经验）
- 测试：pets API 36 → 37 条（含未认证 403、scope 非法 400）


## 19. 管理员全服发放（2026-12-26）

**入口**：`/admin/pets` → 「全服发放」（`/admin/grants` 接口）

- 可发资产：
  - `points` 普通积分
  - `member_points` 会员积分
  - `product` 商城商品（从 products 选：头像框 / 铭牌等，按商品 `duration_days` 计算到期时间，0 = 永久）
- 发放范围：`all` 全服所有人 / `verified` 仅认证成员
- 每人数量：积分 1..1,000,000；商品 1..100 件（每人）
- 备注（≤200 字，仅记录用）
- 立即到账；永久记录
- 权限：`users:edit`（或 superadmin；与原有 /admin/points 调整积分一致）。管理后台的发放区块对无权限者仍显示但会 403。
- 新表 `asset_grants`：id、created_by、asset、amount、product_id、product_title、scope、note、recipients、created_at
- 接口：
  - `GET /api/admin/grants` → `{items(最近50), userTotal, verifiedTotal}`
  - `POST /api/admin/grants` → `{id, recipients, asset, amount, scope, productId, productTitle, note}`
- 实现要点：
  - 积分：先给没有 user_stats 的人补一行；`UPDATE user_stats SET col = col + ? WHERE user_id IN (SELECT id FROM users WHERE scope)`
  - 商品：按 scope 取用户 id，批量 `INSERT INTO purchases`（每批 10 人 × 8 参 = 80 个绑定参数，避开 D1 100 上限）
  - 每次发放写 `asset_grants` 一条（含 recipients 人数）
  - 发放后**没有撤回**（要改需管理员手动处理）
- 后台 UI：资产类型 / 每人数量 / 发放范围（带人数）/ 商品选择（选了 product 才出现）/ 备注 → 确认弹窗 → 显示「已发放给 N 人」；下方显示最近发放记录
- `SCHEMA_VERSION = 2026-12-26a`
- 测试：pets API 37 → 41 条（全服积分、verified 范围、商品发放、参数校验与权限）

## 20. 新手任务保底 Lv.10（2026-12-26）

需求：**新手任务必须保证所有稀有度的灵宠都能升到 Lv.10**。

修复两处漏洞：
1. **还没领灵宠就完成任务**：之前认证玩家在领首只前看榜，`view_power_rank / view_deify_rank` 会被标记完成；
   但此时没有灵宠可领 200 经验，之后也不会补发 → 总经验 < 4500 → 到不了 10 级。
   - `bumpQuest` 现在先检查有没有灵宠；没有就**不推进、不消耗任务**
2. **完成后保底补齐**：新增 `ensureNewbieLevel10(db, userId, cfg)`：
   - 7 个新手任务全部 completed 后，若第一只灵宠 level < 10，按 `等级×100` 的公式把差额经验补到 Lv.10
   - 不挑稀有度（普通 150 / 稀有 280 / 史诗 520 / 传说 1314 / 典藏不限，上限都 > 10）
   - 触发时机：任何新手任务完成时 + 每次 `GET /pets/me`（可修复历史漏发的账号）
- 正常路径的经验和仍为 4500 = 1→10；此处保底是幂等的差额补齐
- 测试：pets API 41 → 44 条（未领灵宠看榜不消耗任务 / 漏发后保底 / 五档稀有度都能到 10）

## 21. 十连可全部放弃，返还 10% 积分（2026-12-26）

- 十连结果界面新增「**全部放弃**」按钮（选 1 张留下 之外的第二种选择）
- 放弃后：整批 10 张作废（batch.status = `abandoned`），**按 `Math.floor(cost × tenAbandonRefundRate)` 返还积分**，默认 10%（180 → **18**）
- 返还走 `addPoints` + `pet_point_ledger`（kind = `draw_abandon_refund`，ref = batchId）
- 不可重复放弃；放弃后不能再选卡（choose 会 400）
- 返还比例可在后台 config 改：`gacha.tenAbandonRefundRate`（0~1）
- 接口：`POST /api/pets/draw/abandon` `{batchId}` → `{refunded}`
- `/pets/me` 的 pendingBatches 增加 `cost`、`refund`；`POST /pets/draw` 的 ten 响应增加 `refund`
- 界面：十连结果提示下方一条「也可以全部放弃，返还 10% 积分（约 18 积分）」+ 「全部放弃」按钮 + 确认弹窗
- 测试：pets API 44 → 47 条（放弃返还且不可再选/重复放弃、返还可配置、权限与越权）

## 22. 数值平衡：四维整体 ÷10（2026-12-26）

线上数值太大（典藏 Lv1 攻击 5–7 万、血量 190 万；普通 Lv10 攻击 276、血量 1 万）→ **所有初始数值 ÷10**。

新的初始区间（Lv1 随机）：

| 级别 | 攻击 | 防御 | 血量 | 智力 |
|---|---|---|---|---|
| 普通 | 10–110 | 10–90 | 50–1300 | 5–40 |
| 稀有 | 200–440 | 150–400 | 1200–7000 | 112–230 |
| 史诗 | 550–750 | 400–550 | 9000–13000 | 340–400 |
| 传说 | 1600–2500 | 1200–1800 | 25000–60000 | 600–1400 |
| 典藏 | 4000–7200 | 3000–5500 | 90000–200000 | 2000–5000 |

**战力档位不变**，公式同步改：
- 旧：`√(攻×防) + 血量×0.05 + 智力×0.5`
- 新：`√(攻×防)×10 + 血量×0.5 + 智力×5`（`power.atkDefWeight = 10`）
- 验证仍落回原档：150–1888 / 2888–8888 / 10888–15288 / 28888–58888 / 88888–188888

**战斗伤害**：`(攻击 − 防御×0.5) × damageScale(10) × 克制 × 随机(0.9~1.1)` → 与旧伤害量级一致，战斗回合数不变。

**迁移（自动，一次性）**
- `pet_config`：老配置缺 `balanceVersion` → 把 `stats.initialRanges`、`power`、`battle.damageScale`、`battle.defenseFactor` 重置成新默认并写回；其它设置（价格、概率等）保留
- 已有 `pets`：`atk/def/hp/intel` 和 `base_atk/base_def/base_hp/base_intel` 全部 ÷10（四舍五入，最小 1），`power` 用新公式重算
- 待选的十连批次 `pet_batches.items` 里的四维也 ÷10
- `settings.pet_balance_version = '2'`；`balanceVersion` 新默认 = 2
- `SCHEMA_VERSION` 仍为 `2026-12-26a`（没有新表，只是数据迁移）
- 测试：pets API 47 → 49 条（档位验算 + 旧数据迁移）

## 23. 数值平衡 v3：稀有以上初始战力档下调（2026-12-26）

需求方给的新初始战力档（防止初始差距过大、追不回来）：

| 稀有度 | v2 幂级 | **新档（v3）** |
|---|---|---|
| 普通 | 150–1888 | **150–2000** |
| 稀有 | 2888–8888 | **1500–4000** |
| 史诗 | 10888–15288 | **3000–8000** |
| 传说 | 28888–58888 | **5000–10000** |
| 典藏 | 88888–188888 | **8000–15000** |

`stats.initialRanges` 按新档反推（公式不变：`√(攻×防)×10 + 血×0.5 + 智×5`）：

| 级别 | 攻击 | 防御 | 血量 | 智力 |
|---|---|---|---|---|
| 普通 | 10–100 | 10–100 | 50–1200 | 5–80 |
| 稀有 | 75–200 | 75–200 | 900–2400 | 60–160 |
| 史诗 | 150–400 | 150–400 | 1800–4800 | 120–320 |
| 传说 | 250–500 | 250–500 | 3000–6000 | 200–400 |
| 典藏 | 400–750 | 400–750 | 4800–9000 | 320–600 |

- `balanceVersion` → 3；老配置（balanceVersion 2）会自动把 stats 重置成新默认（其余设置保留）
- **v3 迁移** `ensurePetBalanceV3(db)`：已有灵宠按「旧档位里的相对位置」等比例映射进新档位；
  atk/def/hp/intel 同比例缩放、base_* 同 factor 缩放、power 用新公式重算
  - 例：旧传说 power 36320（旧档 28888–58888 的 24.8%）→ 新档约 6239
  - 待选十连批次 pet_batches.items 同样按此规则缩放
  - 标记 settings `pet_balance_version = '3'`
- 战力公式/伤害公式不变；测试：pets API 49 条（新档端点验算 + v3 迁移）

## 24. 修复 v3 迁移循环 + v4 存量灵宠重新铺开（2026-12-26）

**事故**：v3 迁移的版本守卫写成了 `mark === '2'` / `mark === '3'`。
v3 把 settings `pet_balance_version` 写成 `'3'` 后，下一次请求 v2 迁移又满足「不是 2」→ 再 ÷10，
随后 v3 又按旧档位把战力映射回新档下限……每个请求循环压一次，存量灵宠全被压到各档下限（同稀有度全一样）。

- 修复（`cc34ca0`）：守卫改为版本号只增 `if (mark && Number(mark.value) >= N) return`；
  加回归测试「v3 之后再调 v2/v3 不会改数值」
- 线上已确认数值稳定在档位下限、不再继续下降

**v4 修复**（`ensurePetBalanceV4`）：被压扁的存量灵宠用 id 的确定性哈希在新档内重新铺开
- `u = (fnv(id+':a') + fnv(id+':b')) / 2`，`target = newLo + u × (newHi − newLo)`
- 四维等比缩放到 target 战力（循环微调，避免取整偏差）；base_* 同 factor；power 重算
- pending 十连批次同样处理
- settings `pet_balance_version = '4'`，只执行一次
- 测试：pets API 50 → 51 条（v4 repair）

## 25. 品质概率调整（2026-12-26）

需求方给的「从低至高」：55 / 35 / 15 / 5 / 0.1（合计 110.1，不是 100）。
经确认 → **按相对权重归一化**：

| 稀有度 | 权重 | 归一化概率 |
|---|---|---|
| 普通 | 55 | 49.9546% |
| 稀有 | 35 | 31.7893% |
| 史诗 | 15 | 13.6240% |
| 传说 | 5 | 4.5413% |
| 典藏 | 0.1 | 0.0908% |

- `DEFAULT_PET_CONFIG.gacha.rates` 设为 `55/110.1` 等五个比值；`pickWeighted` 本来就按总和归一化，抽卡逻辑不用改
- 后台概率公示（/pets/draw）显示 49.95 / 31.79 / 13.62 / 4.54 / 0.09 %
- `balanceVersion → 5`：旧配置（存了旧 rates）自动重置 rates 为新默认
- 十连保底（至少 1 张史诗+）仍保留；十连保底替换的级别内相对权重也跟着新 rates 走
- 测试：新增归一化后的五档率断言（和 = 1、各值等于 55/110.1 …）

## 26. 签到 / 仓库 / 灵宠商店 / 封神榜排序 / 后台 UI 重构（2026-12-26）

### 每日签到
- 认证用户每天**首次打开灵宠界面（GET /pets/me）自动签到**：+1000 积分、经验丹×10、复活卡×10（北京时间 0 点重置）
- 新表 `pet_checkins`（user_id PK、last_date、streak、total）；同日重复打开不重复发
- 签到奖励在 `pet_config.checkin = { points: 1000, expPill: 10, reviveCard: 10 }` 可调
- /pets/me 响应加 `checkin: { justChecked, streak, reward }`；首页自动 toast「每日签到：+1000 积分 · 经验丹×10 · 复活卡×10」+ 一行「每日签到已领取 · 连续 N 天」

### 道具 & 个人仓库
- 新表 `pet_items`（id, name, description, kind, value, price, active, sort）、`pet_inventory`（user_id, item_id, count）
- 默认道具（`ensurePetItemsSeed`）：`exp_pill` 经验丹（value=100 经验，price=100）、`revive_card` 复活卡（price=500）
- 使用道具：`POST /pets/:id/use {itemId}`
  - 经验丹：活着且未满级 → `giveExp(+value)`，仓库 -1，可能升级/封神
  - 复活卡：只对 status='dead' 的灵宠 → status='alive'，仓库 -1
- `/pets/me` 响应加 `inventory: [{itemId,count,name,description,kind,value,price,active}]`

### 灵宠商店
- 页面 `/pets/shop`：显示上架道具 + 价格 + 已有数量；购买（1 个/次，确认框）
- 接口：`GET /pets/shop`、`POST /pets/shop/buy {itemId, count}`（积分扣款、写 ledger `shop_buy`、加仓库）
- 入口：灵宠主页「灵宠商店 / 我的仓库」两个卡片
- 个人仓库页 `/pets/inventory`：展示持有道具与数量；可点「使用」→ Sheet 选灵宠（经验丹选活宠、复活卡选死宠）

### 管理员：商店道具 + 后台 UI 重构
- 新接口 `GET/POST /admin/pet-items`、`DELETE /admin/pet-items/:id`（权限 content:publish）
  - 可改：名字、说明、效果类型（exp_pill/revive）、效果数值、价格、排序、上下架
  - 有玩家仓库里还有该道具时不能删（可下架）
- **后台 `/admin/pets` 重排为 5 个标签页**：品种 / 数值配置 / 全服灵宠 / 全服发放 / 商店道具
  - 品种：搜索 + 稀有度筛选 + 分页（每页 12 条），不再 400 条铺满
  - 全服灵宠：搜索 + 分页 20 条；展开调整全部数值（原有）
  - 数值配置：JSON（全部数值）；全服发放（原有）
  - 商店道具：新表单（新增/编辑/删除）
- 用户端删掉所有「管理员后台调整」类文案（如抽取页那句）

### 封神榜排序
- 从「按封神时间 asc」改为 **按战力从高到低**：`ORDER BY p.power DESC, p.level DESC, p.deified_at ASC`
- 榜单页文案改为「达到门槛自动封神，按战力从高到低排。」

### 其他
- `SCHEMA_VERSION = 2026-12-26b`
- 测试：pets API 51 → 56 条（签到、商店、仓库、道具使用、道具后台、封神榜排序）

## 27. 商店「仓库已有」位置 + 经验丹批量使用（2026-12-26）

- 灵宠商店：原来在说明行后面的「已有 N」挪到**购买按钮下面**，文案改为「**仓库已有：N**」（没有也显示 0）
- 仓库 / 经验丹：支持**批量使用**——一次选 N 颗给同一只灵宠
  - 仓库使用弹层顶部多一个「使用数量」输入框 + 「全部（N）」按钮（经验丹数量 >1 时显示）
  - `POST /pets/:id/use` 增加 `count`（默认 1）
    - 经验丹：循环 `giveExp(value)` N 次；到满级自动停，多扣的颗数退回仓库（返回 `used` = 实际用掉的数量）
    - 复活卡：一次只能用 1 张（count>1 → 400）
    - 超出持有数量 → 400「仓库里没有这么多道具」
  - 返回增加 `used`；仓库剩余 = 原持有 − used
- 测试：pets API 56 → 57 条（批量用 3 颗 → 用掉 3、剩 7；超量 400）

## 28. 设备登录代审批 / 精力恢复制 / 精力丹（2026-12-26）

### 管理员代批设备登录授权申请
- 新接口（需要 `users:edit`）：
  - `GET /admin/login-requests` → 所有成员 pending 的登录申请（5 分钟内有效；过期自动置 expired）
  - `POST /admin/login-requests/:id {action:'approve'|'deny', mode:'concurrent'|'exclusive'}` → 代为批准/拒绝
  - 批准逻辑与原 `/auth/requests/:id` 相同：upsertAuthDevice + createSession + 写 token；exclusive 先 dropOtherSessions
- 后台页面 `/admin/login-requests`：管理中心「登录授权申请」入口（users:edit）
  - 列出申请人、设备、时间；按钮「批准同时登录 / 批准单机登录 / 拒绝」；10 秒轮询
- 申请设备轮询 `/auth/request-status?id=` 拿到 approved + token 即可登录

### 精力：恢复制 + 统一 100 + 等级折扣
- config 新增：
  - `energy.max = 100`（上限统一，不再随等级成长）、`energy.regenMinutes = 5`（每 5 分钟 +1）
  - `energyCost.perLevelDiscount = 0.005`、`energyCost.minRatio = 0.2`
    - 实际耗精力 = `max(1, round(基础耗精力 × max(minRatio, 1 − level×perLevelDiscount)))`
  - `energyBuff.chance = 0.4`、`energyBuff.multiplier = 1.5`、`energyBuff.minutes = 120`
- 去掉每日 0 点回满（ensureDaily 现在只刷新心情）和升级 +energy_max
- 懒恢复：`ensureEnergy` 在 GET /pets/me 与行动时按 `energy_at` 补差（每 5 分钟 1 点，封顶 100）
  - 动作用掉精力时重置 energy_at = now
- 迁移 `ensurePetEnergyRules`（settings `pet_energy_rules_v2=1`）：全部 pets energy_max=100、energy=min(energy,100)、energy_at=now
- 新列 pets：energy_at、buff_kind、buff_until、buff_mult；SCHEMA_VERSION → 2026-12-26c
- PetDetail 的行动按钮显示「按当前等级算的实际耗精力」；显示精力恢复说明；有 buff 显示徽章

### 两种精力丹（新增默认商店道具，seed 版本 2）
| 道具 | kind | value | 价格 | 效果 |
|---|---|---|---|---|
| 聚气丹 | energy_pill_low | 50 | 120 积分 | 恢复 50% 精力（当前上限的 50%） |
| 九转回灵丹 | energy_pill_high | 100 | 400 积分 | 回满精力；40% 概率得「灵光护体」 |

- 「灵光护体」：2 小时内，冥想/修炼/探险经验 ×1.5（`buff_kind='insight'`, 按 buff_until 判断过期）
- 精力丹也支持「使用数量」批量（数量>1 时显示，用不完/满精力自动停并退回）
- 管理后台道具类型下拉新增两种精力丹；后台仍可改价格/数值/上下架

### 测试
- pets API 57 → 61 条：精力恢复计时、等级折扣、精力丹 50%/100% + 必触发增益、管理员代批登录申请

## 29. 数值配置表单化 + 签到奖励可自由配置（2026-12-26）

- 后台「数值配置」由只有 JSON 文本域 → **分组数值表单**（`src/pages/admin/PetConfigEditor.tsx`）：
  - 抽奖：单抽/十连积分、五档品质概率（显示合计，应=1）、十连保底、十连放弃返还比例
  - 战力公式：`power.atkDefWeight / hpWeight / intelWeight`
  - 初始四维区间（5 档 × 4 属性，逗号分隔的「最小,最大」）
  - 等级与升级、形态阈值、行动、精力、精力折扣、灵光护体、探索事件概率、心情权重/倍率
  - 对战、封神、小窝费用表、命名、元素加成、新手任务、首只免费
  - 自动铺出配置对象里全部数值字段（含数组）；底部保留「高级：直接编辑 JSON」兜底所有字段
  - 所有输入改完点「保存数值配置」即存 `pet_config`，立即生效
- **签到奖励可自由配置**：`checkin` 改成 `{ points, items:[{itemId,count}] }`
  - 表单里可加/删任意道具、改数量；把旧 `{expPill,reviveCard}` 配置自动迁移成 items
  - 签到响应 reward 变成 `{points, items:[{itemId,name,count}]}`；前端签到 toast 用动态道具文案
- 测试：pets API 61 → 62 条（后台改签到积分/道具后按新配置发放）

## 30. 灵宠商店批量购买（2026-12-26）

- 商店每个道具新增数量选择：`− / 输入框 / ＋`（1~99）、「最多买 N 个」按钮（按当前积分与单价算出，上限 99）
- 实时显示「合计 N 积分」；购买按钮显示 `购买 ×N`；确认弹窗显示总价
- 一次调用 `POST /pets/shop/buy { itemId, count }`：按 单价×数量 扣积分、库存加 N、写 ledger
- 返回 `spent`、`count`（购买后该道具持有数）
- 校验：数量 1~99 整数；超过持有上限/积分不足返回 400
- 测试：pets API 62 → 63 条（一次买 3 个 300 分、余 700；100 个被拒）

## 31. 兑换 / 抽卡确认优化 / 随机事件 / 清心涤尘丹 / 经验曲线（2026-12-26）

### 会员积分 → 普通积分（1:10）
- 新接口 `POST /store/exchange {amount}`：扣 `member_points` amount，加 `points` amount×10；返回 rate/exchanged/addedPoints/points/memberPoints
- 积分商城钱包下方加「兑换积分」入口 → Sheet：数量输入、1/10/50/全部、实时「可得 N 普通积分」
- 在积分商城买普通积分商品却积分不够时 → 自动提示并打开兑换 Sheet，预填「还差多少会员积分」（向上取整）
- 抽卡页 / 灵宠商店加「去积分商城用会员积分兑换（1:10）」链接

### 确认框「今日不再提示」 + 十连改版
- `ConfirmOptions.todayKey`：传了就显示「今日不再提示」勾选框；确认且勾选 → localStorage 写 `yacc:confirm-no-more:<key>` = 北京日期，同 key 当天确认框直接通过（不再弹）
- 应用到：单抽确认（todayKey pet-draw-single-confirm）、十连确认（pet-draw-ten-confirm）、放弃并十连（pet-draw-abandon-confirm）
- 十连结果页原来「全部放弃」按钮 → 改为「十连抽取」：
  - 点击 → 确认「是否放弃全部灵宠？返还 10% 积分，然后花费十连积分再抽一次」
  - 确认后自动 abandon + 立即 draw ten；先检查「当前积分 + 返还 >= 十连费用」
  - 不再需要单独点放弃

### 行动随机事件（冥想 / 修炼 / 探险）
- config 新增 `randomEvents: { chance: 0.12, events: PetRandomEventDef[] }`
  - 事件 `kind`: `quiz`（问答）/ `buff`（直接增益）/ `debuff`（直接减益）
  - `weight` 权重；`text` 题干/描述；quiz 有 `options` + `answer`（0 基）
  - 问答：`success` / `failure` = `{name, expMul, minutes}`；直接事件用 `outcome`
  - 默认 4 个事件：仙缘问答、五行问心（问答）、福至心灵（buff）、心魔滋生（debuff）
- 行动结束后按 `chance` 抽一次 → 再按 weight 选事件：
  - quiz：写 `pet_random_quizzes` 返回 `event:{type:'quiz', id, petId, name, text, options}`（不泄露答案）
  - 其他：立即给宠物加 `effects` 效果并返回 `event:{type:'effect', ...}`
- 效果存 pets.effects(JSON)：`{name, kind:'buff'|'debuff', expMul, until}`；行动经验 × 所有生效效果的 expMul
- 新接口 `POST /pets/quiz-answer {id, choice}`：答对 success / 答错 failure → 加对应效果；同一 quiz 只能答一次
- `/pets/me` 返回 `quizzes:[...]`（未答题，24h 内）；PetDetail 自动显示答题 Sheet（选项按钮）
- 管理后台：数值配置里新增「随机事件」编辑区（总概率、事件名/类型/权重/描述/选项/答案/成功与失败效果），可增删事件

### 清心涤尘丹（还原丹）
- 新默认道具：`cleanse_pill`（kind `cleanse`），清心涤尘丹，800 积分，sort 5（seed 版本 → 3）
- 使用：清除**所有 debuff 效果**；若心情是差/很差 → 恢复为「一般」；死亡状态不能清（也不能复活）
- 无负面效果时不可用（返回 400）
- 商店效果文案 / 管理员道具类型下拉已加；仓库使用弹层可用（一次 1 颗）

### 行动经验 / 属性收益 & 前期加速、后期放缓
- config.level 新增：`earlyExpBoost = 1.5`、`earlyExpBoostMaxLevel = 100`、`expLevelExponent = 0.85`
  - `earlyMul = 1 + earlyExpBoost × max(0, 1 − level / earlyExpBoostMaxLevel)`（1 级 ×2.5 → 100 级 ×1）
  - 行动经验 = `round(level ^ expLevelExponent × expMul × mood × buff × effectMul × earlyMul)`
  - 属性收益同样乘 `earlyMul`（前期更高）
- 默认行动数值上调：冥想 12 / 修炼 12 / 探险 18（原 10/10/15）；冥想加智力 2–4、修炼加攻/防 2–3
- 效果：低等级 ~2×→ 100 级后 1×，且 `level^0.85` 使后期每级变慢

### 其他
- SCHEMA_VERSION → `2026-12-26d`；pets 新列 `effects`；新表 `pet_random_quizzes`
- 测试：pets API 63 → 67 条（兑换 / 随机事件增益 / 问答 / 清心涤尘丹）

## 32. 灵宠战力榜 Top 20 + 每周天榜称号（2026-12-26）

### 榜单
- 战力榜 `LIMIT 10` → **20**；排序仍 `power DESC, level DESC, created_at ASC`
- 页面 Segmented 文案改「战力榜 Top 20」，说明加「每周一 00:00（北京时间）结算，前 20 名获得 7 天称号」
- leaderboard 响应新增 `weekly: {weekKey, expiresAt}`，每项新增 `weeklyTitle: {title, style, rank} | null`
- Rank 页在主人名旁渲染新称号铭牌（`.svip--tianbang1..4`）

### 每周结算（`ensurePetWeeklyTitles`，在 handlePetRoutes 入口调用）
- 时间：`petWeekInfo()` 按北京时间算周一 00:00 起的一周；每周一 00:00 后的第一次访问结算，幂等（settings `pet_weekly_settle` = weekKey；原子 UPDATE 领取）
- 取**当时**的战力前 20；同一账号多只上榜只按最高名次发一个
- 称号（方案 G）：
  - 第1名 `天榜·破晓执炬`（style `tianbang1`）
  - 第2名 `天榜·守夜星辰`（`tianbang2`）
  - 第3名 `天榜·回声之刃`（`tianbang3`）
  - 第4–20名 `天榜·微光同行`（`tianbang4`）
- 写入 users：titles 加称号、title_expires[title]=下周一 ISO、title_styles[title]=对应 style、
  shown_titles 把新称号放最前（去重，最多 3 个）
- 新表 `pet_weekly_titles`（week_key, user_id, pet_id, rank, title, style, created_at, expires_at; PK week_key+user_id）
- SCHEMA_VERSION → `2026-12-26e`
- **到期过滤修复**：`parseShown` 接受 title_expires 并过滤已过期的展示称号（全部 8 个调用点都传了），否则过期 weekly 称号还会显示

### 铭牌样式
- `BadgeStyle` + `BADGE_STYLES` 新增 tianbang1..4
- components.css 新增四档：黑紫金 / 月华银蓝 / 赤霞古铜 / 青玉墨绿，左侧「壹/贰/叁/灵」灵印，
  1 名有流光、其余静态；prefers-reduced-motion 关闭动画
- 设计稿：`docs/pet-weekly-title-design.md` + `docs/design/pet-weekly-title-mockup.svg`

### 测试
- pets API 67 → 69 条：结算后 1/2/3 各称号、4–20 同名、titleExpires 7 天内、titleStyles/style、leaderboard weeklyTitle；过期后 /auth/me 的 titles 与 shownTitles 不含它
- 原「最多 10 名」测试改名/断言为 20

## 33. 兑换比例后台可调 + 称号铭牌预览页（2026-12-26）

- 设置项 `settings.member_exchange_rate`（默认 10）；`/store/exchange` 改为读它（之前写死 10），`/store` 返回 `exchangeRate`
- 新接口：`GET/POST /admin/exchange-rate {rate}`（权限 content:publish；1~100000 整数）
- 后台「商品管理」(`/admin/products`) 顶部新增「会员积分 → 普通积分 兑换比例」卡片，可改并保存
- 积分商城 / 兑换 Sheet / 积分不足提示 / 预填所需数量 都改用动态比例；抽卡与灵宠商店链接去掉写死的 1:10
- 新页面 `/admin/pet-title-preview`（灵宠管理页顶部「预览天榜称号铭牌 →」）：用真实 `WeeklyTitleBadge` 渲染 4 档称号 + 说明
- 测试：pets API 69 → 70 条（管理员改比例 → 商城展示和兑换按 1:5）

## 34. 随机事件编辑区折叠（2026-12-26）

后台数值配置的随机事件编辑区改为**折叠列表**：每行显示名称 / 类型徽章 / 权重 / 编辑按钮 / 删除；
点「编辑」才展开完整表单（原名/类型/权重/文本/选项/答案/成功与失败效果），同一时间只展开一个；
添加新事件自动展开。触发概率仍在顶部一行，事件区标题显示事件数量。大幅减少页面高度。

## 35. 灵宠商店限购（2026-12-26）

- `pet_items` 新增 `limit_enabled`（0/1）、`limit_count`（每人累计限购数量）；新表
  `pet_item_purchases(user_id, item_id, bought, updated_at)` 记录每个用户每个道具累计已购
- 后台「商店道具」编辑/新增表单新增：`开启限购（每人累计）` 勾选 + `限购数量` 数字
  - 开启时数量至少 1（400）；更新时未传 limit 字段保留原值；新增默认不限购
  - 道具列表摘要显示「每人限购 N 个」
- `/pets/shop` 返回每个道具 `bought`、`limitLeft`（未限购 null）
- `/pets/shop/buy` 校验：已买满或本次 count 超过剩余 → 400「每人限购 N 个…」；
  扣分后用带条件的 UPSERT 累计 `bought`（`WHERE bought + excluded.bought <= limit`），
  并发超限时退回积分并报错；成功后返回 bought/limitLeft
- 商店 UI：显示「每人限购 N 个 · 已购 x · 剩余 y」；售罄按钮变「已限购」并禁用；
  「最多买 N 个」受剩余额度限制；关闭限购后恢复正常购买
- SCHEMA_VERSION → `2026-12-26f`
- 测试：pets API 70 → 71 条（限购 2 → 买 2 成功、再买 400、关闭后可买）

### 修复：天榜称号在个人主页/论坛显示成身份默认铭牌（2026-12-26）
- 根因：`parseTitleStyles` 用服务端 `BADGE_STYLES` 白名单校验，之前只把 `tianbang1..4` 加到了前端常量，
  服务端读 `title_styles` 时把这些键过滤掉 → `TitleBadges` 拿不到 style → 回退成身份默认铭牌。
  （榜单行用的是 `weeklyTitle.style` 直接渲染，所以榜单当时反而是新的铭牌。）
- 修复：服务端 `BADGE_STYLES` 白名单加上 `tianbang1..4`；测试加 `/auth/me` 的 titleStyles 断言。

## 36. 个人战力总榜 + 铭牌 2/3 档改色（2026-12-26）

### 个人战力总榜
- `GET /pets/leaderboard?scope=personal`：按 `owner_id` 分组，`SUM(power)` = 账号全部灵宠战力和，取前 20
  - 排序 `total_power DESC, MAX(power) DESC, MIN(created_at) ASC`；返回 `{rank, owner:{name,uid}, power, petCount}`
  - 未触发 weekly 称号逻辑（个人总榜不参与每周天榜）；不动查榜任务
- Rank 页 Segmented 新增「个人战力总榜」tab（scope: power / personal / deify）
  - 每行：名次 + 玩家名（链到主页）+ 拥有灵宠数 + 总战力
  - 说明：按账号统计全部灵宠的战力之和，展示全服前 20 名
- 测试 pets API 71 → 72：账号 A 3 只 100+200+300=600，账号 B 1 只 700 → B 第 1；A petCount 3 / power 600

### 铭牌配色调整
- 第 2 名 → 紫霞月华（#180f2c→#2c1c4d，边 #c9a6f2，字 #ecdcff）
- 第 3 名 → 沧浪青蓝（#071c2a→#10394f，边 #7ecfe8，字 #d6f4ff）
- 第 1 名保持玄黑琥珀橙金，第 4–20 青玉不变；同步设计稿 + SVG

## 37. 战力榜只取个人最强灵宠（2026-12-26）

- `scope=power` 战力榜：先对每个 owner 取最强的一只（`p2.power DESC, p2.level DESC, p2.created_at ASC, p2.id ASC LIMIT 1`），再全服排序取前 20
  → 同一账号最多出现一只灵宠；不再被同一人的多只宠物占榜
- 每周天榜称号结算 `ensurePetWeeklyTitles` 同步用这个口径（每人最强宠进前 20，名次连续，不再跳名次）
- 个人战力总榜（scope=personal）不变：仍是全部灵宠战力和
- Rank 页战力榜说明改为「每人只取最强的一只灵宠，按战力从高到低展示前 20 名…」
- 测试 pets API 72 → 73：同账号 10000+100 只显示 10000 那只；周结算该账号第 1、另一账号第 2（名次不跳）

## 38. 周榜口径变更后重新发放本周称号（2026-12-26）

- `ensurePetWeeklyTitles` 的结算标记升级为 `${weekKey}|v2`（`PET_WEEKLY_SETTLE_VERSION='2'`），
  旧标记 `weekKey` 会被视为待结算 → 部署后第一次访问自动重算本周
- 同周重新结算时：读取本周旧 `pet_weekly_titles` 快照 → 对每个旧得主，
  **只在 title_expires[title] 等于快照 expires_at 时**移除该称号的 titles/title_styles/title_expires/shown_titles
  → 删除本周旧快照 → 用新「每人最强一只」口径重选前 20 并重新发放（名次连续）
- 避免误删管理员或其它来源的同名称号（用到期时间匹配判断）
- 测试 pets API 73 → 74：首轮甲1/乙2/丙3 → 改战力 → 模拟旧标记触发重结算 → 丙1/乙2/甲3；
  甲的旧称号从 titles/shownTitles/titleStyles 全部清掉，新称号 + 新铭牌样式正确

## 39. 十连积分不足可单独放弃 + 灵宠图鉴（2026-12-26）

### 十连卡池不再卡死
- 之前只有「十连抽取」按钮（需要 `当前积分+返还 >= 十连价`），没积分时就只能看着卡池
- 现在补回独立的「**放弃本次结果**」按钮：确认后只放弃、返还 10% 积分，不需要再抽
- 保留「十连抽取」：确认放弃并返还 10% 后自动再十连
- 两个确认框共用 todayKey `pet-draw-abandon-confirm`（今日不再提示）
- 点「十连抽取」但积分不足时，提示里会引导「可以先点放弃本次结果」

### 灵宠图鉴
- 新接口 `GET /pets/codex`：全部 `pet_species`（按稀有度 common→collection → sort → created 排序），
  每项 `{...speciesView, active, owned, ownedCount}`，并返回 `{total, collected}`
  - 登录时按 `pets.species_id`（当前账号）标记已收集；匿名时 owned 全 false
- 新页面 `/pets/codex`（灵宠主页新卡片「灵宠图鉴」）：
  - 顶部收集进度 N / total + 进度条
  - 搜索品种名/简介 + 稀有度筛选（含「不限定稀有度」）
  - 卡片网格：图片（无图用首字占位）、名字、稀有度·已收集/未收集、简介
  - 分批加载（每批 60 个 + 「显示更多」）
- 测试 pets API 74 → 75：图鉴返回品种字段、owned/ownedCount/collected，匿名 owned=false

## 40. 升级成长率太低 → 提高 15 倍并给旧灵宠补差（2026-12-26）

- 现象：升级每级只加 `base × 0.002 × (1+level/100)`，1→13 级累计约 +3%，13 级军犬 1.2w 打不过 2 级紫狗 1.3w
- 默认 `level.growthRate`: **0.002 → 0.03**（每级成长 ×15；成长率仍可在后台「数值配置」改）
  - 1→13 级约 +40% 基础四维（原 +3%），13 级军犬可明显超过 2 级高一初始的紫狗
  - 满级成长也更可观（等级 1000 约 180 倍基础 → 典藏可达封神战力线）
- 新迁移 `ensurePetGrowthRebalance`（settings flag `pet_growth_rebalance_v2`，ensureSchema 调用）：
  - 读旧配置 growthRate（如 0.002）；newRate = max(旧, 0.03)（管理员调更高则保留）
  - 写回 pet_config.level.growthRate
  - 对每只已有灵宠：按旧/新公式逐级取整求累计差额，**加在现有四维上**（保留训练/随机加点），再 powerOf 重算战力
  - 顺带包含 from-base base_* 不变
- 测试 pets API 75 → 76（0.002→0.03 迁移 13 级 +delta、保留手动加成、重算战力）

## 41. 图鉴收集状态筛选（2026-12-26）

- `/pets/codex` 页面新增 Segmented：「全部 / 已拥有 / 未拥有」，与搜索、稀有度筛选同时生效；切换时重置分批加载

## 42. 品种可设定性别（2026-12-26）

- `pet_species` 新增 `gender TEXT`（null=不设定，抽取时随机）；SCHEMA_VERSION → `2026-12-26g`
- 后台「品种」新增/编辑表单 + 创建表单新增性别下拉：随机（留空）/ 雌 female / 雄 male / 中性 neutral
- `/admin/pet-species` POST 校验（非法 400）、保存；更新时未传 gender 保留旧值；`speciesView` 返回 gender
- 抽卡 `rollSpec`：品种 gender 是合法值（female/male/neutral）时 **固定使用**；否则仍随机 female/male/neutral
- 测试 pets API 76 → 77：设雌→抽到雌；改中性→新抽中性；清空→null；非法 400

## 43. 图鉴排序/灰罩、死亡复活提示、随机事件防重复、经验加速、抽卡保底（2026-12-27）

### 图鉴
- 「全部」时已拥有的排最前（客户端稳定排序 owned 优先）
- 未拥有：图片灰度 + 半透明（`.pet-codex-card:not(.pet-codex-card--owned)`），已拥有正常色

### 死亡提示
- 灵宠详情页死亡块：提示「使用复活卡可以立刻复活它」；
  有复活卡（inventory revive_card）→ 「使用复活卡复活（剩 N 张）」按钮；没有 → 「去灵宠商店买复活卡」
- 战报页：attacker pet 死亡时提示 + 「去灵宠详情用复活卡复活」链接

### 随机事件防重复
- config `randomEvents.cooldownMinutes` 默认 720（12h）
- 新表 `pet_event_log(id, pet_id, user_id, event_id, created_at)`
- 选择随机事件前过滤：该 pet 在 cooldown 内已触发过的 event_id 不再参与抽选；候选为空则不触发
- 触发后写 log（quiz 和 effect 都写）；后台随机事件编辑新增「冷却分钟」数值
- 测试：chance=1 只有一个事件 → 第1次生效，紧接着另一次行动 event null

### 经验加速
- `level.earlyExpBoost` 1.5 → **3**（前期额外经验最高 4 倍，100级线性回落到1倍）
- 迁移 `ensurePetExpBoostV3`（settings `pet_exp_boost_v3`，不会降低管理员设得更高的值）
- 模拟：一天把 100+288 精力用满 ≈38 次行动，从 1 级到 **13 级**（原来 9 级）；后期靠 level^0.85 放缓

### 抽卡保底
- config `pity`: `enabled, randomEvery, randomRarity, randomSpeciesIds[], selectEvery, selectRarity, selectSpeciesIds[]`
  - 默认 每 100 抽随机典藏；每 150 抽自选典藏；pool 为空=该品质全部品种
- 累计抽数 = `pet_draws` 的 SUM(kind ten→10, single→1)；领取状态 `pet_pity_state(user_id, random_claimed, select_claimed)`
- `/pets/me` 加 `pity: {enabled,totalDraws,random:{every,rarity,available,claimed,progress},select:{...},selectPool:[species views]}`
- 新接口 `POST /pets/pity/claim-random`（随机池随机一只）、`POST /pets/pity/claim-select {speciesId}`（自选池挑一只）
  - 校验可用次数/槽位；领取直接入窝，不扣积分、不计抽数；返回 pet + pity
  - 保底宠按对应品质 roll 四维；品种 gender 若设了沿用
- 抽卡页保底卡：累计抽数、两种保底进度/还差多少、可领次数、领取按钮、自选保底弹层选池内灵宠
- 后台抽卡保底编辑：开关、随机/自选每多少抽、品质、可选品种池（可搜索复选，多选，空=该品质全部）
- 后续奖池系列规划：`docs/pet-gacha-pool-plan.md`
- SCHEMA_VERSION → `2026-12-27a`；测试 pets API 77 → 79（保底、事件冷却）

## 44. 保底交互调整 + 首页灵宠入口挪到顶栏（2026-12-27）

- 随机保底改为**自动发放**：`/pets/me` 在累计达到 randomEvery 后自动把随机品质灵宠发到小窝（`autoClaimRandomPity`），
  有 pending 十连未选或小窝满时缓发；返回 `pity.autoGranted`（新进入的 pets 也含它）；Draw/首页/详情加载时 toast 提示
- 抽卡页不再有「领取随机保底」按钮；改为在「单抽/十连」按钮下方文字提示：
  `每 100 抽必得典藏品质灵宠 · 已累计 N 抽（进度/100）`；若已达成待空位自动发会标出
- 自选保底保留按钮（每 150 抽可自选），点击弹层；弹层从文字列表改成**带灵宠图片的卡片网格**（无图首字占位）
- 首页：删掉 hero 和最新推荐中间的大灵宠卡片；灵宠系统移到顶栏右上角小图标入口（与公告铃铛并排，NavBar 新 actionClassName 多动作容器）

## 45. 清空保底历史累计，从 0 重新记（2026-12-27）

- 新设置 `pet_pity_count_since` = 清零时间点；`petPityTotalDraws` 只统计 `created_at >= 该时间` 的抽卡
  - 旧 `pet_draws` 记录保留（首只资格、十连成本等还要用）
  - 顺带修正：累计只统计 `kind IN ('single','ten')`，不再把 `starter` 免费领取算成 1 抽
- 清空所有 `pet_pity_state`（random_claimed/select_claimed 归零）
- 迁移 `ensurePetPityCountReset`（settings `pet_pity_count_reset_v1`，ensureSchema 调用，一次）：
  设置 since = now → DELETE pet_pity_state → 写标记
- 测试 pets API 79 → 80：历史抽卡不算、已领状态清零、重置后新抽卡从 0 累计

## 46. 管理员授权其他账号“添加灵宠品种”（2026-12-27）

- 新表 `pet_species_grants(id,user_id,note,created_by,created_at,revoked_at)`：管理员给账号授予「提交新图鉴品种」权限
- 品种新列：`base_level INTEGER NOT NULL DEFAULT 1`（抽出时的初始等级）、`submitted_by`（投稿人）
- 后台「灵宠管理」新增「授权添加」tab（需 content:publish）：搜索选择账号 + 备注 → 授予；
  列表显示有效授权并可撤销；非管理员/无权限 403
- 被授权人（灵宠主页出现「添加灵宠品种（N）」入口 → `/pets/grant-add`）：
  - 上传图片（≤1MB，JPG/PNG/WebP；base64），填 名称 / 简介 / 稀有度 / 性别 / 初始等级(1~1000)
  - 提交 `POST /pets/species-submit` → 新建 pet_species（active=1, submitted_by=me, image_key）→ 自动进图鉴池 + 抽卡池
  - 页面列出自己提交过的品种
  - `GET /pets/species-submit` 返回 canSubmit / grants / submissions
- 抽卡：`rollSpec`/`rollSpecForPity` 的 PetSpec 带 level=species.base_level；`insertPet` 按成长公式把 1→初始等级的成长
  计入四维（clamp 到品质等级上限），power 重算；新品种的性别/稀有度规则沿用原有逻辑
- 管理后台品种新增/编辑也可填「初始等级」（baseLevel），保存校验 1~1000
- `/pets/me` 新增 `addGrantCount`（当前有效权限数）
- SCHEMA_VERSION → `2026-12-28a`；测试 pets API 80 → 81

## 47. 管理员管理其他玩家灵宠（复活 / 放生）（2026-12-31）

- 新增 `DELETE /admin/pets/:id`（仅管理员）：从灵宠表删除该灵宠 = 管理员代为放生；不可恢复
- 后台「全服灵宠」→ 某只灵宠「展开调整」编辑区底部新增操作按钮：
  - 灵宠死亡时出现「复活这只灵宠」（把 status 改回 alive）
  - 「管理员放生」：确认框显示「将把这只灵宠从 owner（uid）的小窝删除，不可恢复」→ 调用 DELETE → 刷新列表
- 原有管理员可改所有数值（包括状态/封神/展示/品种等）保留；说明文案补充「管理员可复活/放生」
- 测试 pets API 81 → 82：管理员改死→复活→普通用户不能 DELETE→管理员放生后对方 pets 列表无此宠
