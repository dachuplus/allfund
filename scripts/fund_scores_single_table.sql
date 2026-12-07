-- fund_scores 单表回退（v4.0.82，2026-12-04）
-- 目标：前端不再通过 4 表 JOIN 读评分数据；生产唯一权威表只有 public.fund_scores。
-- 保留 v_fund_scores_all 作为「极薄兼容视图」：只做 n AS name / t1_tt AS t2 两个别名，
-- 不再 JOIN fund_scores_core/scale/allocation/style。列名与列顺序严格保持旧视图 66 列，
-- 因此 CREATE OR REPLACE VIEW 不会破坏依赖它的 fund_scores_main 物化视图。
--
-- 安全边界：
--   1) 本文件只改视图定义 + 删除 core 同步触发器，不重写 fund_scores 数据，
--      可在调度中心写库期间执行；
--   2) 四张拆分表保留、停止写入，仅作回滚快照；
--   3) 物化视图 fund_scores_main 的 SQL 真源已改为直接读 fund_scores，
--      但 DROP+CREATE 重建属于重操作，只在调度中心空闲时由 --rebuild-view 执行。
--
-- 幂等，可重复执行。

-- ───────────────────────────────────────────────────────────────
-- 1. 极薄兼容视图：物理上只读 fund_scores 单表
-- ───────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.v_fund_scores_all AS
SELECT
  f.id,
  f.c::text AS c,
  f.k0w::numeric AS k0w,
  f.k1m::numeric AS k1m,
  f.k3m::numeric AS k3m,
  f.k6m::numeric AS k6m,
  f.k1::numeric AS k1,
  f.k2::numeric AS k2,
  f.k3::numeric AS k3,
  f.k5::numeric AS k5,
  f.k_all::numeric AS k_all,
  f.score_grade::text AS score_grade,
  f.n,
  f.t0,
  f.t1,
  f.t1_tt,
  f.sg,
  f.daily_change,
  f.company,
  f.manage_fee,
  f.fund_manager,
  f.ytd,
  f.r0w,
  f.r1m,
  f.r3m,
  f.r6m,
  f.r1y,
  f.r2y,
  f.r3y,
  f.r5y,
  f.r7y,
  f.r10y,
  f.return_all,
  f.dd1y,
  f.dd2y,
  f.dd3y,
  f.dd5y,
  f.sr1y,
  f.sr2y,
  f.sr3y,
  f.sr5y,
  f.share_scale,
  f.custody_fee,
  f.sale_fee,
  f.found_date,
  f.tags,
  f.ret_anomaly,
  f.has_concept,
  f.has_industry,
  NULL::timestamptz AS updated_at,
  f.n AS name,
  f.t1_tt AS t2,
  f.fund_scale,
  f.fund_scale_prev,
  f.fund_scale_growth,
  f.stock_pct,
  f.bond_pct,
  f.cash_pct,
  f.inst_hold_pct,
  f.indiv_hold_pct,
  f.internal_hold_pct,
  f.invest_style,
  f.style_period,
  NULL::date AS scale_report_date,
  NULL::date AS allocation_report_date,
  NULL::date AS style_report_date,
  -- 2026-12-07：基金状态（正常/新发/清盘）。只能追加到末尾——
  -- CREATE OR REPLACE VIEW 不允许在中间插列，否则破坏依赖它的 fund_scores_main。
  f.fund_status
FROM public.fund_scores f;

GRANT SELECT ON public.v_fund_scores_all TO anon, authenticated, service_role;

-- ───────────────────────────────────────────────────────────────
-- 2. 停止 core 同步触发器：避免每次切换仍旧额外 UPSERT 一张拆分表
-- ───────────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_fund_scores_core_insert_split ON public.fund_scores;
DROP TRIGGER IF EXISTS trg_fund_scores_core_update_split ON public.fund_scores;
DROP TRIGGER IF EXISTS trg_fund_scores_core_delete_split ON public.fund_scores;

NOTIFY pgrst, 'reload schema';
