-- Supabase 免费实例减负：补上卡死期间出现在 statement timeout 日志里的高频查询索引。
--
-- 证据（2026-12-14）：卡死时 Postgres 日志里 application_name=postgrest 的 SQLSTATE 57014
-- 包含下列单行查询，连 PARSE/BIND 阶段都超时，说明整体会话饱和；补齐索引可减少无谓全表扫描。
-- 本脚本幂等，可在 Supabase SQL Editor 里直接执行一次（DDL 不写业务数据，不经过 staging）。
--
-- 目标库：tqhtegazxykkqfcpejky（Supabase 免费实例）

-- 登录后的「我的持仓」：WHERE user_id = $1 ORDER BY updated_at DESC LIMIT/OFFSET
CREATE INDEX IF NOT EXISTS idx_user_portfolios_user_id_updated_at
  ON public.user_portfolios (user_id, updated_at DESC);

-- 每次启动的封禁检查：WHERE user_email = $1（唯一约束若已存在，Postgres 会复用，不会重复建）
CREATE INDEX IF NOT EXISTS idx_blocked_users_user_email
  ON public.blocked_users (user_email);

-- 基金评分元数据：ORDER BY tsq DESC LIMIT 1
CREATE INDEX IF NOT EXISTS idx_fund_scores_meta_tsq
  ON public.fund_scores_meta (tsq DESC);

-- 可选：执行完索引后更新统计信息，帮助 Planner 选对索引（32k 行，开销很小）
ANALYZE public.user_portfolios;
ANALYZE public.blocked_users;
ANALYZE public.fund_scores_meta;
