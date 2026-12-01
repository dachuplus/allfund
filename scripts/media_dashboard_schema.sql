-- 传媒研究看板 · 表结构真源（2026-12-01）
-- 8 张 sheet 的数据按 (week, sheet) 存 JSONB；一个字段一行，便于按周回翻与季度瘦身。
-- 抓数铁律：CI 只写 media_dashboard_staging，校验通过后由 promote 脚本写 production。

CREATE TABLE IF NOT EXISTS public.media_dashboard (
  week text NOT NULL,
  sheet text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week, sheet)
);

CREATE TABLE IF NOT EXISTS public.media_dashboard_staging (
  week text NOT NULL,
  sheet text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week, sheet)
);

ALTER TABLE public.media_dashboard ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_dashboard_staging ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_dashboard_public_read ON public.media_dashboard;
CREATE POLICY media_dashboard_public_read ON public.media_dashboard
  FOR SELECT TO anon, authenticated USING (true);

-- owner 手工录入：只通过 RPC 写，不开直表 INSERT/UPDATE 权限。
CREATE OR REPLACE FUNCTION public.upsert_media_dashboard(p_week text, p_sheet text, p_data jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.email() IS DISTINCT FROM '57502460@qq.com' THEN
    RAISE EXCEPTION 'permission denied';
  END IF;
  INSERT INTO public.media_dashboard (week, sheet, data, updated_at)
  VALUES (p_week, p_sheet, p_data, now())
  ON CONFLICT (week, sheet) DO UPDATE SET data = EXCLUDED.data, updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_media_dashboard(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_media_dashboard(text, text, jsonb) TO anon, authenticated;

COMMENT ON TABLE public.media_dashboard IS '传媒研究看板：8 张 sheet 的周度数据，只填数字/文件标题；判断集中在 company sheet 的 decision_log。';
