export const SCHEMA_SQL = 
`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  uid INTEGER,
  signup_ip TEXT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  avatar TEXT,
  title TEXT,
  titles TEXT,
  shown_titles TEXT,
  badge_style TEXT,
  signature TEXT,
  hide_badge INTEGER NOT NULL DEFAULT 0,
  avatar_frame_until TEXT,
  title_expires TEXT,
  plate_expires TEXT,
  privacy TEXT,
  title_styles TEXT,
  member_id TEXT,
  primary_device_id TEXT,
  warnings INTEGER NOT NULL DEFAULT 0,
  last_warning_at TEXT,
  interaction_until TEXT,
  publish_until TEXT,
  frozen_until TEXT,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'visitor',
  perms TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  signup_keyless INTEGER NOT NULL DEFAULT 0,
  novel_review_exempt INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device TEXT,
  device_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_devices (
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  name TEXT,
  mode TEXT NOT NULL DEFAULT 'concurrent',
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  PRIMARY KEY (user_id, device_id)
);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_recovery_user ON recovery_codes (user_id, used_at);

CREATE TABLE IF NOT EXISTS recovery_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device TEXT,
  device_id TEXT,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  approved_at TEXT,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_recovery_requests_user
  ON recovery_requests (user_id, status, created_at);

CREATE TABLE IF NOT EXISTS password_reset_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  contact TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  handled_by TEXT,
  handled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_password_reset_status
  ON password_reset_requests (status, created_at);

CREATE TABLE IF NOT EXISTS login_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device TEXT,
  device_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  token TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activation_keys (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  spec TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  used_by TEXT,
  used_at TEXT,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  image TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  parent_id TEXT,
  reply_to_name TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published'
);

CREATE INDEX IF NOT EXISTS idx_posts_time ON posts (status, created_at);

CREATE TABLE IF NOT EXISTS post_images (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS post_likes (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_stats (
  user_id TEXT PRIMARY KEY,
  points INTEGER NOT NULL DEFAULT 0,
  last_checkin TEXT,
  streak INTEGER NOT NULL DEFAULT 0,
  visits INTEGER NOT NULL DEFAULT 0,
  gifts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_visits (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_visits_host ON profile_visits (host_id, created_at);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_user ON comments (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_post_images_post ON post_images (post_id);

CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL,
  followee_id TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  comment_id TEXT,
  target_type TEXT,
  target_id TEXT,
  actor_name TEXT,
  body TEXT,
  category TEXT NOT NULL DEFAULT 'social',
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_user
  ON notifications (user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_comments_target
  ON comments (target_type, target_id, status, created_at);

CREATE TABLE IF NOT EXISTS reactions (
  user_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_reactions_target ON reactions (target_type, target_id);

CREATE TABLE IF NOT EXISTS point_tasks (
  kind TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  daily_limit INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  price INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'points',
  kind TEXT NOT NULL DEFAULT 'nameplate',
  value TEXT,
  duration_days INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  value TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases (user_id, created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 系统消息（管理员可编辑发布，可带表单与文件）
CREATE TABLE IF NOT EXISTS system_messages (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  fields TEXT NOT NULL DEFAULT '[]',
  target_type TEXT NOT NULL DEFAULT 'all',
  target_id TEXT,
  target_ids TEXT,
  style TEXT NOT NULL DEFAULT 'normal',
  signature TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  withdrawn_at TEXT
);

CREATE TABLE IF NOT EXISTS system_message_targets (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  read_at TEXT,
  submitted_at TEXT,
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_smt_user ON system_message_targets (user_id, message_id);

CREATE TABLE IF NOT EXISTS system_message_responses (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  snapshot TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  locked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_smr_message ON system_message_responses (message_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_smr_user ON system_message_responses (user_id, updated_at);

CREATE TABLE IF NOT EXISTS system_message_files (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  user_id TEXT,
  field_key TEXT,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_smf_message ON system_message_files (message_id, user_id);

-- 文件内容统一入口（以后换 R2/OSS 时这张表就不再用）
CREATE TABLE IF NOT EXISTS file_blobs (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 举报
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_author_id TEXT,
  target_label TEXT,
  reason TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  handled_by TEXT,
  handled_at TEXT,
  action TEXT,
  note TEXT
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_target ON reports (target_type, target_id);

-- 处罚记录（警告 / 限制互动 / 暂停发布 / 冻结）
CREATE TABLE IF NOT EXISTS user_penalties (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reason TEXT,
  note TEXT,
  report_id TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  lifted_at TEXT,
  lifted_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_penalties_user ON user_penalties (user_id, created_at);

-- 协议同意记录（用户 / 协议 / 版本）
CREATE TABLE IF NOT EXISTS agreement_acceptances (
  user_id TEXT NOT NULL,
  agreement TEXT NOT NULL,
  version TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  ip TEXT,
  PRIMARY KEY (user_id, agreement, version)
);

CREATE INDEX IF NOT EXISTS idx_agreement_user
  ON agreement_acceptances (user_id, version);

-- 书架：小说与文章
CREATE TABLE IF NOT EXISTS novels (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  cover_seed TEXT,
  cover_key TEXT,
  category TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]',
  visibility TEXT NOT NULL DEFAULT 'public',
  status TEXT NOT NULL DEFAULT 'draft',
  review_note TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  upload_mode TEXT NOT NULL DEFAULT 'chapter',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_novels_status ON novels (status, published_at);
CREATE INDEX IF NOT EXISTS idx_novels_author ON novels (author_id, updated_at);

CREATE TABLE IF NOT EXISTS novel_chapters (
  id TEXT PRIMARY KEY,
  novel_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  review_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chapters_novel ON novel_chapters (novel_id, sort);
CREATE INDEX IF NOT EXISTS idx_chapters_status ON novel_chapters (status, created_at);

CREATE TABLE IF NOT EXISTS novel_likes (
  novel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (novel_id, user_id)
);

CREATE TABLE IF NOT EXISTS novel_favorites (
  novel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (novel_id, user_id)
);

CREATE TABLE IF NOT EXISTS chapter_comments (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  image TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cc_chapter ON chapter_comments (chapter_id, created_at);

CREATE TABLE IF NOT EXISTS novel_progress (
  user_id TEXT NOT NULL,
  novel_id TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  percent REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, novel_id)
);

-- 章末点赞（常规点赞，独立于投票）
CREATE TABLE IF NOT EXISTS chapter_likes (
  chapter_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (chapter_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chapter_likes_chapter ON chapter_likes (chapter_id);

-- 投票活动：书架 x票 / 站内投票活动共用
CREATE TABLE IF NOT EXISTS vote_events (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  title TEXT NOT NULL,
  ticket_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  rules TEXT NOT NULL DEFAULT '{}',
  show_live INTEGER NOT NULL DEFAULT 0,
  activity_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  published_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_vote_events_scope ON vote_events (scope, status, start_at);
CREATE INDEX IF NOT EXISTS idx_vote_events_activity ON vote_events (activity_id);

CREATE TABLE IF NOT EXISTS vote_options (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  label TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vote_options_event ON vote_options (event_id, sort);

CREATE TABLE IF NOT EXISTS vote_ticket_ledger (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  source TEXT NOT NULL,
  source_key TEXT NOT NULL DEFAULT '',
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vote_ticket_once
  ON vote_ticket_ledger (event_id, user_id, source, source_key);
CREATE INDEX IF NOT EXISTS idx_vote_ticket_user ON vote_ticket_ledger (event_id, user_id);

CREATE TABLE IF NOT EXISTS vote_ballots (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (event_id, user_id, option_id)
);

CREATE INDEX IF NOT EXISTS idx_vote_ballots_event ON vote_ballots (event_id, option_id);

CREATE TABLE IF NOT EXISTS vote_adjustments (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vote_adjust_event ON vote_adjustments (event_id, option_id);

CREATE TABLE IF NOT EXISTS vote_results (
  event_id TEXT PRIMARY KEY,
  snapshot TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT
);

-- 灵宠养成：灵宠本体
CREATE TABLE IF NOT EXISTS pets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  species_id TEXT,
  name TEXT NOT NULL,
  gender TEXT NOT NULL,
  element TEXT NOT NULL,
  rarity TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  exp INTEGER NOT NULL DEFAULT 0,
  atk INTEGER NOT NULL,
  def INTEGER NOT NULL,
  hp INTEGER NOT NULL,
  intel INTEGER NOT NULL,
  energy INTEGER NOT NULL DEFAULT 100,
  energy_max INTEGER NOT NULL DEFAULT 100,
  mood TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'alive',
  power INTEGER NOT NULL DEFAULT 0,
  base_atk INTEGER NOT NULL,
  base_def INTEGER NOT NULL,
  base_hp INTEGER NOT NULL,
  base_intel INTEGER NOT NULL,
  deified_at TEXT,
  artifact TEXT,
  talents TEXT NOT NULL DEFAULT '[]',
  shown INTEGER NOT NULL DEFAULT 0,
  daily_date TEXT,
  energy_at TEXT,
  buff_kind TEXT,
  buff_until TEXT,
  buff_mult REAL,
  effects TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pets_owner ON pets (owner_id);
CREATE INDEX IF NOT EXISTS idx_pets_power ON pets (power);
CREATE INDEX IF NOT EXISTS idx_pets_deified ON pets (deified_at);

-- 灵宠小窝（第一只到 10 级时创建）
CREATE TABLE IF NOT EXISTS pet_rooms (
  user_id TEXT PRIMARY KEY,
  slots_unlocked INTEGER NOT NULL DEFAULT 1,
  opened_at TEXT,
  updated_at TEXT NOT NULL
);

-- 十连待选批次
CREATE TABLE IF NOT EXISTS pet_batches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  items TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  chosen_index INTEGER,
  chosen_pet_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pet_batches_user ON pet_batches (user_id, status);

-- 抽卡流水
CREATE TABLE IF NOT EXISTS pet_draws (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  batch_id TEXT,
  kind TEXT NOT NULL,
  rarity TEXT,
  cost INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pet_draws_user ON pet_draws (user_id, created_at);

-- 行动记录（冷却判断）
CREATE TABLE IF NOT EXISTS pet_actions (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  gains TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pet_actions_pet ON pet_actions (pet_id, kind, created_at);

-- 对战记录
CREATE TABLE IF NOT EXISTS pet_battles (
  id TEXT PRIMARY KEY,
  attacker_user_id TEXT NOT NULL,
  defender_user_id TEXT NOT NULL,
  attacker_pet_id TEXT NOT NULL,
  defender_pet_id TEXT NOT NULL,
  winner_side TEXT NOT NULL,
  log TEXT NOT NULL,
  reward TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pet_battles_attacker ON pet_battles (attacker_user_id, created_at);

-- 新手任务
CREATE TABLE IF NOT EXISTS pet_quests (
  user_id TEXT NOT NULL,
  quest_key TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  PRIMARY KEY (user_id, quest_key)
);

-- 灵宠相关的积分流水
CREATE TABLE IF NOT EXISTS pet_point_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pet_ledger_user ON pet_point_ledger (user_id, created_at);

-- 灵宠品种（外观 + 名字的载体；只定外观，不绑定元素/稀有度）
CREATE TABLE IF NOT EXISTS pet_species (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  image_key TEXT,
  image_url TEXT,
  rarity TEXT,
  gender TEXT,
  base_level INTEGER NOT NULL DEFAULT 1,
  submitted_by TEXT,
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 管理员全服发放记录（积分 / 会员积分 / 商城商品）
CREATE TABLE IF NOT EXISTS asset_grants (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  asset TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  product_id TEXT,
  product_title TEXT,
  scope TEXT NOT NULL DEFAULT 'all',
  note TEXT NOT NULL DEFAULT '',
  recipients INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_asset_grants_time ON asset_grants (created_at);

-- 灵宠商店道具（管理员可增删改）
CREATE TABLE IF NOT EXISTS pet_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  limit_enabled INTEGER NOT NULL DEFAULT 0,
  limit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 个人仓库
CREATE TABLE IF NOT EXISTS pet_inventory (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

-- 每日签到
CREATE TABLE IF NOT EXISTS pet_checkins (
  user_id TEXT PRIMARY KEY,
  last_date TEXT NOT NULL,
  streak INTEGER NOT NULL DEFAULT 1,
  total INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

-- 随机事件 · 待回答的问答
CREATE TABLE IF NOT EXISTS pet_random_quizzes (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  result TEXT
);

-- 每周天榜称号快照
CREATE TABLE IF NOT EXISTS pet_weekly_titles (
  week_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  pet_id TEXT,
  rank INTEGER NOT NULL,
  title TEXT NOT NULL,
  style TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (week_key, user_id)
);

-- 个人限购累计（每个用户在单个道具上已购数量）
CREATE TABLE IF NOT EXISTS pet_item_purchases (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  bought INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

-- 随机事件触发记录（同一灵宠重复事件冷却用）
CREATE TABLE IF NOT EXISTS pet_event_log (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 抽卡保底已领取次数（累计抽数来自 pet_draws）
CREATE TABLE IF NOT EXISTS pet_pity_state (
  user_id TEXT PRIMARY KEY,
  random_claimed INTEGER NOT NULL DEFAULT 0,
  select_claimed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 管理员给账号授予「提交新图鉴品种」的权限
CREATE TABLE IF NOT EXISTS pet_species_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
`
