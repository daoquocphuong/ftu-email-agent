import { CheckCircle2, Eye, EyeOff, Lock, Save, Send, ShieldAlert, X, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ApprovalRequest, PersonalDataField } from '../types/agent';
import {
  isEditablePersonalField,
  maskSensitiveValue,
  PERSONAL_DATA_LABELS,
  SECRET_PII_FIELDS,
} from '../utils/piiGuard';

interface ApprovalModalProps {
  request: ApprovalRequest;
  onApprove: (
    requestId: string,
    editedFields: Record<string, string>,
    note?: string,
    saveToProfile?: boolean
  ) => void;
  onReject: (requestId: string, note?: string) => void;
  onClose?: () => void;
  inline?: boolean;
}

export function ApprovalCard({ request, onApprove, onReject, onClose, inline = false }: ApprovalModalProps) {
  const editableKeys = request.sensitiveFields.filter((f) => isEditablePersonalField(f));
  const actionKeys = request.sensitiveFields.filter((f) => !isEditablePersonalField(f));

  const [fields, setFields] = useState<Record<string, string>>({ ...request.editableFields });
  const [enabledFields, setEnabledFields] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    editableKeys.forEach((k) => {
      init[k] = true;
    });
    return init;
  });
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [saveToProfile, setSaveToProfile] = useState(true);
  const [userNote, setUserNote] = useState('');

  // Keep synced if request prop changes (e.g., modal reused for another request)
  useEffect(() => {
    setFields({ ...request.editableFields });
    const init: Record<string, boolean> = {};
    request.sensitiveFields
      .filter((f) => isEditablePersonalField(f))
      .forEach((k) => {
        init[k] = true;
      });
    setEnabledFields(init);
    setRevealedSecrets({});
    setUserNote('');
  }, [request.id]);

  const isPending = request.status === 'pending';

  const handleApproveClick = () => {
    const approvedPayload: Record<string, string> = {};
    editableKeys.forEach((k) => {
      if (enabledFields[k] !== false) {
        approvedPayload[k] = (fields[k] || '').trim();
      }
    });
    onApprove(request.id, approvedPayload, userNote.trim() || undefined, saveToProfile);
  };

  const toggleRevealSecret = (key: string) => {
    setRevealedSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
          <p className="text-xs leading-relaxed text-slate-700">{request.reason}</p>
        </div>

        {/* External Action Scope Badge (NOT an editable text box!) */}
        {actionKeys.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/60 px-3.5 py-2.5 text-xs text-rose-900">
            <Send className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <div className="font-bold">Hành động cần cấp quyền: Chuẩn bị nội dung gửi/nộp ra bên ngoài</div>
              <p className="mt-0.5 text-rose-800/90">
                Sub-Agent chỉ soạn sẵn bản nháp / gói dữ liệu — hệ thống <strong>không bao giờ tự bấm gửi email</strong> thay bạn.
              </p>
            </div>
          </div>
        )}

        {/* Directly Editable Personal Data Fields */}
        {editableKeys.length > 0 && (
          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Lock className="h-4 w-4 text-amber-600" />
                <span>
                  Dữ liệu cá nhân sẽ chèn ({editableKeys.length} trường — chỉnh sửa trực tiếp bên dưới)
                </span>
              </div>
              {isPending && (
                <span className="text-[11px] text-slate-500">
                  Bỏ tick ô nếu bạn không muốn chia sẻ trường đó
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {editableKeys.map((fieldKey) => {
                const meta = PERSONAL_DATA_LABELS[fieldKey as PersonalDataField];
                const rawVal = fields[fieldKey] ?? '';
                const isSecret = SECRET_PII_FIELDS.has(fieldKey);
                const isChecked = enabledFields[fieldKey] !== false;
                const showPlain = !isSecret || revealedSecrets[fieldKey] || !rawVal;

                return (
                  <div
                    key={fieldKey}
                    className={`rounded-xl border p-3 transition ${
                      !isChecked
                        ? 'border-slate-200 bg-slate-50/70 opacity-60'
                        : !rawVal.trim() && isPending
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200 bg-white focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        {isPending && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) =>
                              setEnabledFields((prev) => ({ ...prev, [fieldKey]: e.target.checked }))
                            }
                            className="h-3.5 w-3.5 accent-emerald-600"
                          />
                        )}
                        <span>{meta?.label || fieldKey}</span>
                      </label>
                      {meta?.sensitivity === 'high' && (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200">
                          NHẠY CẢM CAO
                        </span>
                      )}
                    </div>

                    {isPending ? (
                      <div className="relative flex items-center">
                        <input
                          type={showPlain ? 'text' : 'password'}
                          disabled={!isChecked}
                          value={rawVal}
                          placeholder={meta?.placeholder || 'Nhập thông tin thật của bạn...'}
                          onChange={(e) =>
                            setFields((prev) => ({
                              ...prev,
                              [fieldKey]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 pr-8 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-xs placeholder:text-slate-400 focus:border-rose-500 focus:outline-none disabled:bg-slate-100"
                        />
                        {isSecret && rawVal && (
                          <button
                            type="button"
                            onClick={() => toggleRevealSecret(fieldKey)}
                            className="absolute right-2 text-slate-400 hover:text-slate-700"
                            title={showPlain ? 'Ẩn giá trị' : 'Hiện giá trị'}
                          >
                            {showPlain ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="truncate font-mono text-sm text-slate-800">
                        {rawVal ? (isSecret ? maskSensitiveValue(fieldKey, rawVal) : rawVal) : '(Không cung cấp)'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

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
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToProfile}
                onChange={(e) => setSaveToProfile(e.target.checked)}
                className="h-4 w-4 accent-rose-700"
              />
              <Save className="h-3.5 w-3.5 text-slate-500" />
              <span>Lưu các thông tin vừa chỉnh sửa vào Hồ sơ cá nhân FTU cục bộ để dùng cho các email sau</span>
            </label>

            <input
              type="text"
              placeholder="Ghi chú kiểm duyệt hoặc dặn dò thêm cho Sub-Agent (tùy chọn)..."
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
                onClick={handleApproveClick}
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
