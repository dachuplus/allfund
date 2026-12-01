/**
 * 传媒研究看板数据层
 *
 * 读：匿名直连 Supabase（只读客户端，不打代理），按 (week, sheet) 取 JSONB。
 * 写：仅管理员通过 RPC upsert_media_dashboard，函数内校验 auth.email()，
 *     前端不开直表写权限。CI 抓取走 media_dashboard_staging → 校验 → 生产。
 */
import { supabase, supabaseDirect } from './supabase.js'

/** 取某一周全部 sheet，返回 { control: {...}, macro: {...}, ... } */
export async function fetchMediaDashboard(week) {
  if (!week) return {}
  const { data, error } = await supabaseDirect
    .from('media_dashboard')
    .select('sheet,data')
    .eq('week', week)
  if (error) throw error
  const out = {}
  for (const row of data || []) out[row.sheet] = row.data || {}
  return out
}

/** 取已有周次列表（倒序），用于周次下拉 */
export async function fetchMediaDashboardWeeks() {
  const { data, error } = await supabaseDirect
    .from('media_dashboard')
    .select('week')
    .order('week', { ascending: false })
  if (error) throw error
  return [...new Set((data || []).map(r => r.week))].filter(Boolean)
}

/** 管理员写入单张 sheet（整张覆盖，按周 + sheet 主键幂等） */
export async function saveMediaSheet(week, sheet, data) {
  const { error } = await supabase.rpc('upsert_media_dashboard', {
    p_week: week,
    p_sheet: sheet,
    p_data: data,
  })
  if (error) throw error
}
