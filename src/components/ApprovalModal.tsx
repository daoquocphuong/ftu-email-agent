import { CheckCircle2, Eye, EyeOff, Lock, ShieldAlert, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { ApprovalRequest, PersonalDataField } from '../types/agent';
import { maskSensitiveValue, PERSONAL_DATA_LABELS } from '../utils/piiGuard';

interface ApprovalModalProps {
  request: ApprovalRequest;
  onApprove: (requestId: string, editedFields: Record<string, string>, note?: string) => void;
  onReject: (requestId: string, note?: string) => void;
  onClose?: () => void;
  inline?: boolean;
}

export function ApprovalCard({ request, onApprove, onReject, onClose, inline = false }: ApprovalModalProps) {
  const [fields, setFields] = useState<Record<string, string>>({ ...request.editableFields });
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [userNote, setUserNote] = useState('');

  const isPending = request.status === 'pending';

  const content = (
    <div
      className={`rounded-2xl border bg-white shadow-sm ${
        isPending ? 'border-amber-300 approval-pulse' : 'border-slate-200'
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-start justify-between gap-3 rounded-t-2xl border-b px-5 py-4 ${
          isPending
            ? 'bg-gradient-to-r from-amber-50 to-orange-50/70 border-amber-200'
            : request.status === 'approved'
            ? 'bg-emerald-50/70 border-emerald-200'
            : 'bg-rose-50/70 border-rose-200'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isPending
                ? 'bg-amber-500 text-white'
                : request.status === 'approved'
                ? 'bg-emerald-600 text-white'
                : 'bg-rose-600 text-white'
            }`}
          >
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Cổng phê duyệt dữ liệu cá nhân (HITL)
              </span>
              <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                {request.subAgentName}
              </span>
            </div>
            <h3 className="mt-1 text-base font-bold text-slate-900">{request.actionTitle}</h3>
          </div>
        </div>
        {onClose && !inline && (
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70 hover:text-slate-800"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="space-y-4 p-5">
        <div className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700 border border-slate-200/80">
          <p className="font-semibold text-slate-900 mb-1">Lý do Sub-Agent xin cấp quyền:</p>
          <p>{request.reason}</p>
        </div>

        {/* Sensitive fields editor */}
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Lock className="h-4 w-4 text-amber-600" />
              <span>Dữ liệu cá nhân sẽ được sử dụng ({request.sensitiveFields.length} trường)</span>
            </div>
            <button
              type="button"
              onClick={() => setRevealSensitive((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {revealSensitive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealSensitive ? 'Ẩn giá trị nhạy cảm' : 'Hiện & Chỉnh sửa chi tiết'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {request.sensitiveFields.map((fieldKey) => {
              const meta = PERSONAL_DATA_LABELS[fieldKey as PersonalDataField];
              const rawVal = fields[fieldKey] ?? '';
              const displayVal = revealSensitive ? rawVal : maskSensitiveValue(fieldKey, rawVal);

              return (
                <div
                  key={fieldKey}
                  className="rounded-xl border border-slate-200 bg-white p-3 transition hover:border-amber-300"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      {meta?.label || fieldKey}
                    </label>
                    {meta?.sensitivity === 'high' && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200">
                        NHẠY CẢM CAO
                      </span>
                    )}
                  </div>
                  {isPending && revealSensitive ? (
                    <input
                      type="text"
                      value={rawVal}
                      onChange={(e) =>
                        setFields((prev) => ({
                          ...prev,
                          [fieldKey]: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-200"
                    />
                  ) : (
                    <p className="truncate font-mono text-sm text-slate-800">{displayVal}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Preview */}
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
            Phạm vi hành động dự kiến
          </p>
          <p className="whitespace-pre-line text-xs leading-relaxed text-slate-700">
            {request.previewContent}
          </p>
        </div>

        {isPending ? (
          <div className="space-y-3 pt-1">
            <input
              type="text"
              placeholder="Ghi chú kiểm duyệt (tùy chọn, VD: Đã kiểm tra đúng STK BIDV)..."
              value={userNote}
              onChange={(e) => setUserNote(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100"
            />
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => onReject(request.id, userNote)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
              >
                <XCircle className="h-4 w-4" />
                Từ chối & Chặn Agent
              </button>
              <button
                type="button"
                onClick={() => onApprove(request.id, fields, userNote)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                Phê duyệt & Cho phép thực thi
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-xs text-slate-600 border border-slate-200">
            <span>
              Trạng thái:{' '}
              <strong className={request.status === 'approved' ? 'text-emerald-700' : 'text-rose-700'}>
                {request.status === 'approved' ? 'Đã phê duyệt & thực thi' : 'Đã từ chối'}
              </strong>
            </span>
            {request.userNote && <span className="italic">Ghi chú: “{request.userNote}”</span>}
          </div>
        )}
      </div>
    </div>
  );

  if (inline) return content;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto">{content}</div>
    </div>
  );
}
