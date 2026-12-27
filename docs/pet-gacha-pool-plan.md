# 灵宠抽卡奖池系列 · 后续规划（先不实现）

## 目标
参考常见抽卡游戏的「限定池 / 角色池」，把现在的单一大池升级为可配置、可轮换的奖池系列：
每个奖池有自己的名称、宣传图、开放时间、可抽品种、概率、保底规则与专属货币/消耗。

## 数据模型（计划）
- `pet_gacha_pools`
  - id, name, description, banner_url, icon, active, sort
  - start_at, end_at（null 常驻；到期自动关闭）
  - cost_mode: points/special_ticket
  - rates: 各品质概率 JSON
  - species_ids: 本池可出的品种（及可选权重 / up 标记）
  - pity_random_every / pity_random_rarity / pity_random_species_ids
  - pity_select_every / pity_select_rarity / pity_select_species_ids
- `pet_pool_pity_state`：user_id + pool_id 的累计抽数、已领随机/自选次数
  （保底进度按池隔离，换池不清空/不清空可配置）
- `pet_draws` 加 pool_id 字段；现有抽卡都归「标准池」
- 历史 / 总累计抽数保留（现有 `pet_draws` 已能 SUM）

## 交互
- 抽取页顶部：横向奖池 Tab（标准池 / 限定池 …）、倒计时、剩余时间、概率公示
- 每池展示：UP 品种、可出品种列表、品质概率、独立保底进度
- 卡池切换时，单抽/十连的费用与概率、保底都读该池配置
- 结束后池子变「已结束」，记录保留；保底进度按「是否继承」配置处理

## 后台
- 奖池列表：复制、启用/停用、排序、立即结束
- 编辑：名称/简介/横幅、开始结束时间、品质概率、可抽品种池、UP 品种、概率、保底规则
- 新池上线预览（模拟抽 1000 次的概率分布）

## 迁移路径
1. 新建默认「标准池」，把现有 gacha 配置与 pity 配置迁进去
2. Draw 页读取 pool；没有指定 pool 时默认标准池
3. 旧 pet_draws 回填 pool_id = 标准池
4. 每个池保底独立计数（或继承，可配置）
5. 后续再做限定池、UP、限时活动、专属券

## 本次先做（已完成）
普通池的「累计抽数保底」：每 100 抽随机典藏、每 150 抽自选典藏（阈值/品质/可选品种都可后台改）。
奖池系列等确认这套保底数据稳定后再加。
