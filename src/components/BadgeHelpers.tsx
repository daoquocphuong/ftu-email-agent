import type { EmailCategory, EmailStatus, SubAgentStatus, TaskPriority } from '../types/agent';

export const CATEGORY_META: Record<EmailCategory, { label: string; color: string }> = {
  dao_tao: { label: 'Quản lý Đào tạo', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  hoc_bong_ctct: { label: 'Học bổng & CTCT', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  hoc_thuat: { label: 'Học thuật / Môn học', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  tai_chinh: { label: 'Tài chính - Học phí', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  su_kien: { label: 'Sự kiện / Workshop', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  thong_tin: { label: 'Bản tin / Thông tin', color: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const PRIORITY_META: Record<TaskPriority, { label: string; color: string }> = {
  urgent: { label: 'KHẨN CẤP', color: 'bg-red-600 text-white' },
  high: { label: 'Ưu tiên cao', color: 'bg-orange-100 text-orange-800 border border-orange-200' },
  medium: { label: 'Trung bình', color: 'bg-sky-100 text-sky-800 border border-sky-200' },
  low: { label: 'Tham khảo', color: 'bg-emerald-100 text-emerald-800 border border-emerald-200' },
  none: { label: 'Không có việc', color: 'bg-slate-100 text-slate-500 border border-slate-200' },
};

export const EMAIL_STATUS_META: Record<EmailStatus, { label: string; color: string }> = {
  unprocessed: { label: 'Chưa phân tích', color: 'bg-slate-100 text-slate-600' },
  analyzing: { label: 'AI đang phân tích...', color: 'bg-violet-100 text-violet-700 animate-pulse' },
  planned: { label: 'Đã lập kế hoạch', color: 'bg-sky-100 text-sky-700' },
  running_agents: { label: 'Sub-Agent đang chạy...', color: 'bg-indigo-100 text-indigo-700 animate-pulse' },
  awaiting_approval: { label: 'Chờ phê duyệt PII', color: 'bg-amber-100 text-amber-800 border border-amber-300' },
  completed: { label: 'Đã hoàn thành', color: 'bg-emerald-100 text-emerald-700' },
  no_action: { label: 'Không có việc', color: 'bg-slate-100 text-slate-500' },
};

export const SUB_AGENT_STATUS_META: Record<SubAgentStatus, { label: string; color: string }> = {
  queued: { label: 'Đang chờ', color: 'bg-slate-100 text-slate-600' },
  running: { label: 'Đang thực thi', color: 'bg-indigo-100 text-indigo-700 animate-pulse' },
  awaiting_approval: { label: 'Cần phê duyệt 🔒', color: 'bg-amber-100 text-amber-800 border border-amber-300' },
  approved_running: { label: 'Đang chạy sau duyệt', color: 'bg-emerald-100 text-emerald-700 animate-pulse' },
  completed: { label: 'Hoàn thành', color: 'bg-emerald-100 text-emerald-800 border border-emerald-200' },
  rejected: { label: 'Đã từ chối', color: 'bg-rose-100 text-rose-700 border border-rose-200' },
  failed: { label: 'Gặp lỗi', color: 'bg-red-100 text-red-700' },
};

export function formatShortDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getDeadlineCountdown(iso?: string): { text: string; isUrgent: boolean } | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  const diffHours = Math.round((target - Date.now()) / (1000 * 60 * 60));
  if (diffHours < 0) return { text: 'Đã quá hạn', isUrgent: true };
  if (diffHours < 24) return { text: `Còn ${Math.max(1, diffHours)} giờ`, isUrgent: true };
  const days = Math.ceil(diffHours / 24);
  return { text: `Còn ${days} ngày`, isUrgent: days <= 3 };
}
