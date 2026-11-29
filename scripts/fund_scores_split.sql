-- fund_scores 按列垂直拆分（v4.0.73，2026-11-29）
-- 目标：把同一张 46 列大表的写入竞争拆成 4 张表；前端读 v_fund_scores_all。
-- 过渡期保留 fund_scores 原表和所有现有写库脚本：
--   1) 语句级触发器只把 core 列同步到 fund_scores_core（每日权威数据）；
--   2) scale / allocation / style 由各自脚本直接写对应新表；
--   3) 前端切读视图，回滚只需把 from('v_fund_scores_all') 改回原表。
-- 本脚本幂等，可重复执行。

-- ───────────────────────────────────────────────────────────────
-- 1. 四张表
-- ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.fund_scores_core (
  id bigint PRIMARY KEY,
  c text NOT NULL UNIQUE,
  k0w numeric, k1m numeric, k3m numeric, k6m numeric,
  k1 numeric, k2 numeric, k3 numeric, k5 numeric, k_all numeric,
  score_grade text, n text, t0 text, t1 text, t1_tt text, sg integer,
  daily_change double precision, company text, manage_fee text, fund_manager text,
  ytd double precision,
  r0w double precision, r1m double precision, r3m double precision, r6m double precision,
  r1y double precision, r2y double precision, r3y double precision, r5y double precision,
  r7y double precision, r10y double precision, return_all double precision,
  dd1y double precision, dd2y double precision, dd3y double precision, dd5y double precision,
  sr1y double precision, sr2y double precision, sr3y double precision, sr5y double precision,
  share_scale numeric, custody_fee numeric, sale_fee numeric, found_date text,
  tags text[], ret_anomaly boolean NOT NULL DEFAULT false,
  has_concept boolean, has_industry boolean,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fund_scores_scale (
  c text PRIMARY KEY,
  fund_scale double precision,
  fund_scale_prev double precision,
  fund_scale_growth double precision,
  report_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fund_scores_allocation (
  c text PRIMARY KEY,
  stock_pct double precision, bond_pct double precision, cash_pct double precision,
  inst_hold_pct double precision, indiv_hold_pct double precision, internal_hold_pct double precision,
  report_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fund_scores_style (
  c text PRIMARY KEY,
  invest_style text,
  style_period text,
  report_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fsc_t0_k3 ON public.fund_scores_core (t0, k3 DESC);
CREATE INDEX IF NOT EXISTS idx_fsc_t0_t1 ON public.fund_scores_core (t0, t1_tt);

-- ───────────────────────────────────────────────────────────────
-- 2. RLS：anon / authenticated 必须同时覆盖（历史坑：只给 anon 会登录读 0 行）
-- ───────────────────────────────────────────────────────────────
ALTER TABLE public.fund_scores_core ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_scores_scale ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_scores_allocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_scores_style ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fs_core_public_read" ON public.fund_scores_core;
CREATE POLICY "fs_core_public_read" ON public.fund_scores_core
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "fs_scale_public_read" ON public.fund_scores_scale;
CREATE POLICY "fs_scale_public_read" ON public.fund_scores_scale
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "fs_alloc_public_read" ON public.fund_scores_allocation;
CREATE POLICY "fs_alloc_public_read" ON public.fund_scores_allocation
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "fs_style_public_read" ON public.fund_scores_style;
CREATE POLICY "fs_style_public_read" ON public.fund_scores_style
  FOR SELECT TO anon, authenticated USING (true);

GRANT SELECT ON public.fund_scores_core, public.fund_scores_scale,
  public.fund_scores_allocation, public.fund_scores_style TO anon, authenticated, service_role;

-- ───────────────────────────────────────────────────────────────
-- 3. 读视图：列与原 fund_scores 保持同名，前端只换表名即可
-- ───────────────────────────────────────────────────────────────
DROP VIEW IF EXISTS public.v_fund_scores_all;
CREATE VIEW public.v_fund_scores_all AS
SELECT
  co.*,
  co.n AS name,
  co.t1_tt AS t2,
  sc.fund_scale, sc.fund_scale_prev, sc.fund_scale_growth,
  al.stock_pct, al.bond_pct, al.cash_pct,
  al.inst_hold_pct, al.indiv_hold_pct, al.internal_hold_pct,
  st.invest_style, st.style_period,
  sc.report_date AS scale_report_date,
  al.report_date AS allocation_report_date,
  st.report_date AS style_report_date
FROM public.fund_scores_core co
LEFT JOIN public.fund_scores_scale sc ON sc.c = co.c
LEFT JOIN public.fund_scores_allocation al ON al.c = co.c
LEFT JOIN public.fund_scores_style st ON st.c = co.c;

GRANT SELECT ON public.v_fund_scores_all TO anon, authenticated, service_role;

-- ───────────────────────────────────────────────────────────────
-- 4. 初始回填（只读 fund_scores，写新表；幂等）
-- ───────────────────────────────────────────────────────────────
INSERT INTO public.fund_scores_core (
  id, c, k0w, k1m, k3m, k6m, k1, k2, k3, k5, k_all,
  score_grade, n, t0, t1, t1_tt, sg, daily_change, company, manage_fee, fund_manager,
  ytd, r0w, r1m, r3m, r6m, r1y, r2y, r3y, r5y, r7y, r10y, return_all,
  dd1y, dd2y, dd3y, dd5y, sr1y, sr2y, sr3y, sr5y,
  share_scale, custody_fee, sale_fee, found_date, tags, ret_anomaly, has_concept, has_industry
)
SELECT
  id, c, k0w, k1m, k3m, k6m, k1, k2, k3, k5, k_all,
  score_grade, n, t0, t1, t1_tt, sg, daily_change, company, manage_fee, fund_manager,
  ytd, r0w, r1m, r3m, r6m, r1y, r2y, r3y, r5y, r7y, r10y, return_all,
  dd1y, dd2y, dd3y, dd5y, sr1y, sr2y, sr3y, sr5y,
  share_scale, custody_fee, sale_fee, found_date, tags, ret_anomaly, has_concept, has_industry
FROM public.fund_scores
ON CONFLICT (c) DO UPDATE SET
  id = EXCLUDED.id, k0w = EXCLUDED.k0w, k1m = EXCLUDED.k1m, k3m = EXCLUDED.k3m,
  k6m = EXCLUDED.k6m, k1 = EXCLUDED.k1, k2 = EXCLUDED.k2, k3 = EXCLUDED.k3,
  k5 = EXCLUDED.k5, k_all = EXCLUDED.k_all, score_grade = EXCLUDED.score_grade,
  n = EXCLUDED.n, t0 = EXCLUDED.t0, t1 = EXCLUDED.t1, t1_tt = EXCLUDED.t1_tt,
  sg = EXCLUDED.sg, daily_change = EXCLUDED.daily_change, company = EXCLUDED.company,
  manage_fee = EXCLUDED.manage_fee, fund_manager = EXCLUDED.fund_manager, ytd = EXCLUDED.ytd,
  r0w = EXCLUDED.r0w, r1m = EXCLUDED.r1m, r3m = EXCLUDED.r3m, r6m = EXCLUDED.r6m,
  r1y = EXCLUDED.r1y, r2y = EXCLUDED.r2y, r3y = EXCLUDED.r3y, r5y = EXCLUDED.r5y,
  r7y = EXCLUDED.r7y, r10y = EXCLUDED.r10y, return_all = EXCLUDED.return_all,
  dd1y = EXCLUDED.dd1y, dd2y = EXCLUDED.dd2y, dd3y = EXCLUDED.dd3y, dd5y = EXCLUDED.dd5y,
  sr1y = EXCLUDED.sr1y, sr2y = EXCLUDED.sr2y, sr3y = EXCLUDED.sr3y, sr5y = EXCLUDED.sr5y,
  share_scale = EXCLUDED.share_scale, custody_fee = EXCLUDED.custody_fee,
  sale_fee = EXCLUDED.sale_fee, found_date = EXCLUDED.found_date, tags = EXCLUDED.tags,
  ret_anomaly = EXCLUDED.ret_anomaly, has_concept = EXCLUDED.has_concept,
  has_industry = EXCLUDED.has_industry, updated_at = now();

INSERT INTO public.fund_scores_scale (c, fund_scale, fund_scale_prev, fund_scale_growth)
SELECT c, fund_scale, fund_scale_prev, fund_scale_growth FROM public.fund_scores
ON CONFLICT (c) DO UPDATE SET
  fund_scale = EXCLUDED.fund_scale, fund_scale_prev = EXCLUDED.fund_scale_prev,
  fund_scale_growth = EXCLUDED.fund_scale_growth, updated_at = now();

INSERT INTO public.fund_scores_allocation (
  c, stock_pct, bond_pct, cash_pct, inst_hold_pct, indiv_hold_pct, internal_hold_pct
)
SELECT c, stock_pct, bond_pct, cash_pct, inst_hold_pct, indiv_hold_pct, internal_hold_pct
FROM public.fund_scores
ON CONFLICT (c) DO UPDATE SET
  stock_pct = EXCLUDED.stock_pct, bond_pct = EXCLUDED.bond_pct, cash_pct = EXCLUDED.cash_pct,
  inst_hold_pct = EXCLUDED.inst_hold_pct, indiv_hold_pct = EXCLUDED.indiv_hold_pct,
  internal_hold_pct = EXCLUDED.internal_hold_pct, updated_at = now();

INSERT INTO public.fund_scores_style (c, invest_style, style_period)
SELECT c, invest_style, style_period FROM public.fund_scores
ON CONFLICT (c) DO UPDATE SET
  invest_style = EXCLUDED.invest_style, style_period = EXCLUDED.style_period, updated_at = now();

-- ───────────────────────────────────────────────────────────────
-- 5. 过渡期 core 同步触发器（语句级，按批同步，不逐行打 4 次）
--    只同步 core 列；scale/allocation/style 由各自脚本写新表，避免被旧表旧值覆盖。
-- ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_fund_scores_core_split()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  INSERT INTO public.fund_scores_core (
    id, c, k0w, k1m, k3m, k6m, k1, k2, k3, k5, k_all,
    score_grade, n, t0, t1, t1_tt, sg, daily_change, company, manage_fee, fund_manager,
    ytd, r0w, r1m, r3m, r6m, r1y, r2y, r3y, r5y, r7y, r10y, return_all,
    dd1y, dd2y, dd3y, dd5y, sr1y, sr2y, sr3y, sr5y,
    share_scale, custody_fee, sale_fee, found_date, tags, ret_anomaly, has_concept, has_industry
  )
  SELECT
    id, c, k0w, k1m, k3m, k6m, k1, k2, k3, k5, k_all,
    score_grade, n, t0, t1, t1_tt, sg, daily_change, company, manage_fee, fund_manager,
    ytd, r0w, r1m, r3m, r6m, r1y, r2y, r3y, r5y, r7y, r10y, return_all,
    dd1y, dd2y, dd3y, dd5y, sr1y, sr2y, sr3y, sr5y,
    share_scale, custody_fee, sale_fee, found_date, tags, ret_anomaly, has_concept, has_industry
  FROM new_rows
  ON CONFLICT (c) DO UPDATE SET
    id = EXCLUDED.id, k0w = EXCLUDED.k0w, k1m = EXCLUDED.k1m, k3m = EXCLUDED.k3m,
    k6m = EXCLUDED.k6m, k1 = EXCLUDED.k1, k2 = EXCLUDED.k2, k3 = EXCLUDED.k3,
    k5 = EXCLUDED.k5, k_all = EXCLUDED.k_all, score_grade = EXCLUDED.score_grade,
    n = EXCLUDED.n, t0 = EXCLUDED.t0, t1 = EXCLUDED.t1, t1_tt = EXCLUDED.t1_tt,
    sg = EXCLUDED.sg, daily_change = EXCLUDED.daily_change, company = EXCLUDED.company,
    manage_fee = EXCLUDED.manage_fee, fund_manager = EXCLUDED.fund_manager, ytd = EXCLUDED.ytd,
    r0w = EXCLUDED.r0w, r1m = EXCLUDED.r1m, r3m = EXCLUDED.r3m, r6m = EXCLUDED.r6m,
    r1y = EXCLUDED.r1y, r2y = EXCLUDED.r2y, r3y = EXCLUDED.r3y, r5y = EXCLUDED.r5y,
    r7y = EXCLUDED.r7y, r10y = EXCLUDED.r10y, return_all = EXCLUDED.return_all,
    dd1y = EXCLUDED.dd1y, dd2y = EXCLUDED.dd2y, dd3y = EXCLUDED.dd3y, dd5y = EXCLUDED.dd5y,
    sr1y = EXCLUDED.sr1y, sr2y = EXCLUDED.sr2y, sr3y = EXCLUDED.sr3y, sr5y = EXCLUDED.sr5y,
    share_scale = EXCLUDED.share_scale, custody_fee = EXCLUDED.custody_fee,
    sale_fee = EXCLUDED.sale_fee, found_date = EXCLUDED.found_date, tags = EXCLUDED.tags,
    ret_anomaly = EXCLUDED.ret_anomaly, has_concept = EXCLUDED.has_concept,
    has_industry = EXCLUDED.has_industry, updated_at = now();
  RETURN NULL;
END;
$fn$;

-- 只监听 core 列变更：scale/allocation/style 脚本只改冷列，不再触发全表 core UPSERT。
DROP TRIGGER IF EXISTS trg_fund_scores_core_insert_split ON public.fund_scores;
CREATE TRIGGER trg_fund_scores_core_insert_split
AFTER INSERT ON public.fund_scores
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT
EXECUTE FUNCTION public.sync_fund_scores_core_split();

-- transition table 不能与 UPDATE OF 列清单共存，故 UPDATE 用行级触发器；
-- 只有 UPDATE 语句显式涉及 core 列时才触发，冷列脚本不会触发。
CREATE OR REPLACE FUNCTION public.sync_fund_scores_core_row_split()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  INSERT INTO public.fund_scores_core (
    id, c, k0w, k1m, k3m, k6m, k1, k2, k3, k5, k_all,
    score_grade, n, t0, t1, t1_tt, sg, daily_change, company, manage_fee, fund_manager,
    ytd, r0w, r1m, r3m, r6m, r1y, r2y, r3y, r5y, r7y, r10y, return_all,
    dd1y, dd2y, dd3y, dd5y, sr1y, sr2y, sr3y, sr5y,
    share_scale, custody_fee, sale_fee, found_date, tags, ret_anomaly, has_concept, has_industry
  )
  VALUES (
    NEW.id, NEW.c, NEW.k0w, NEW.k1m, NEW.k3m, NEW.k6m, NEW.k1, NEW.k2, NEW.k3, NEW.k5, NEW.k_all,
    NEW.score_grade, NEW.n, NEW.t0, NEW.t1, NEW.t1_tt, NEW.sg, NEW.daily_change, NEW.company,
    NEW.manage_fee, NEW.fund_manager, NEW.ytd, NEW.r0w, NEW.r1m, NEW.r3m, NEW.r6m,
    NEW.r1y, NEW.r2y, NEW.r3y, NEW.r5y, NEW.r7y, NEW.r10y, NEW.return_all,
    NEW.dd1y, NEW.dd2y, NEW.dd3y, NEW.dd5y, NEW.sr1y, NEW.sr2y, NEW.sr3y, NEW.sr5y,
    NEW.share_scale, NEW.custody_fee, NEW.sale_fee, NEW.found_date, NEW.tags,
    NEW.ret_anomaly, NEW.has_concept, NEW.has_industry
  )
  ON CONFLICT (c) DO UPDATE SET
    id = EXCLUDED.id, k0w = EXCLUDED.k0w, k1m = EXCLUDED.k1m, k3m = EXCLUDED.k3m,
    k6m = EXCLUDED.k6m, k1 = EXCLUDED.k1, k2 = EXCLUDED.k2, k3 = EXCLUDED.k3,
    k5 = EXCLUDED.k5, k_all = EXCLUDED.k_all, score_grade = EXCLUDED.score_grade,
    n = EXCLUDED.n, t0 = EXCLUDED.t0, t1 = EXCLUDED.t1, t1_tt = EXCLUDED.t1_tt,
    sg = EXCLUDED.sg, daily_change = EXCLUDED.daily_change, company = EXCLUDED.company,
    manage_fee = EXCLUDED.manage_fee, fund_manager = EXCLUDED.fund_manager, ytd = EXCLUDED.ytd,
    r0w = EXCLUDED.r0w, r1m = EXCLUDED.r1m, r3m = EXCLUDED.r3m, r6m = EXCLUDED.r6m,
    r1y = EXCLUDED.r1y, r2y = EXCLUDED.r2y, r3y = EXCLUDED.r3y, r5y = EXCLUDED.r5y,
    r7y = EXCLUDED.r7y, r10y = EXCLUDED.r10y, return_all = EXCLUDED.return_all,
    dd1y = EXCLUDED.dd1y, dd2y = EXCLUDED.dd2y, dd3y = EXCLUDED.dd3y, dd5y = EXCLUDED.dd5y,
    sr1y = EXCLUDED.sr1y, sr2y = EXCLUDED.sr2y, sr3y = EXCLUDED.sr3y, sr5y = EXCLUDED.sr5y,
    share_scale = EXCLUDED.share_scale, custody_fee = EXCLUDED.custody_fee,
    sale_fee = EXCLUDED.sale_fee, found_date = EXCLUDED.found_date, tags = EXCLUDED.tags,
    ret_anomaly = EXCLUDED.ret_anomaly, has_concept = EXCLUDED.has_concept,
    has_industry = EXCLUDED.has_industry, updated_at = now();
  RETURN NULL;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_fund_scores_core_update_split ON public.fund_scores;
CREATE TRIGGER trg_fund_scores_core_update_split
AFTER UPDATE OF
  id, c, k0w, k1m, k3m, k6m, k1, k2, k3, k5, k_all,
  score_grade, n, t0, t1, t1_tt, sg, daily_change, company, manage_fee, fund_manager,
  ytd, r0w, r1m, r3m, r6m, r1y, r2y, r3y, r5y, r7y, r10y, return_all,
  dd1y, dd2y, dd3y, dd5y, sr1y, sr2y, sr3y, sr5y,
  share_scale, custody_fee, sale_fee, found_date, tags, ret_anomaly, has_concept, has_industry
ON public.fund_scores
FOR EACH ROW
EXECUTE FUNCTION public.sync_fund_scores_core_row_split();

-- 评分切换会按基础代码 DELETE 老表；core 表必须同步删除，否则残留僵尸行。
CREATE OR REPLACE FUNCTION public.sync_fund_scores_core_delete_split()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  DELETE FROM public.fund_scores_core
  WHERE c IN (SELECT c FROM old_rows);
  RETURN NULL;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_fund_scores_core_delete_split ON public.fund_scores;
CREATE TRIGGER trg_fund_scores_core_delete_split
AFTER DELETE ON public.fund_scores
REFERENCING OLD TABLE AS old_rows
FOR EACH STATEMENT
EXECUTE FUNCTION public.sync_fund_scores_core_delete_split();

NOTIFY pgrst, 'reload schema';
