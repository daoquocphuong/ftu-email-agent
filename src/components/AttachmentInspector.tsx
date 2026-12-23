import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  ScanSearch,
  Target,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import type { AttachmentInsight, EmailAttachment } from '../types/agent';

interface AttachmentInspectorProps {
  attachments: EmailAttachment[];
  insights?: AttachmentInsight[];
  deepAnalyzed?: boolean;
  isBusy: boolean;
  onUploadFiles: (files: File[]) => Promise<void>;
  onRunDeepAnalysis: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileIcon(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    return { Icon: FileSpreadsheet, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  if (lower.endsWith('.pdf')) {
    return { Icon: FileText, color: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (lower.endsWith('.docx') || lower.endsWith('.doc')) {
    return { Icon: FileText, color: 'bg-blue-50 text-blue-700 border-blue-200' };
  }
  return { Icon: Paperclip, color: 'bg-slate-100 text-slate-600 border-slate-200' };
}

export function AttachmentInspector({
  attachments,
  insights,
  deepAnalyzed,
  isBusy,
  onUploadFiles,
  onRunDeepAnalysis,
}: AttachmentInspectorProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [uploading, setUploading] = useState(false);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    try {
      await onUploadFiles(Array.from(fileList));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const insightByName = new Map((insights || []).map((i) => [i.filename, i]));

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
            <Paperclip className="h-4 w-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">
              Tệp đính kèm ({attachments.length}) & Bóc tách nội dung
            </h4>
            <p className="text-[11px] text-slate-500">
              Hỗ trợ đọc trực tiếp PDF, Word (.docx), Excel (.xlsx/.csv), TXT để rà soát deadline & quy định ẩn
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5 text-indigo-600" />
            <span>{uploading ? 'Đang bóc tách...' : '+ Đính kèm file'}</span>
            <input
              type="file"
              multiple
              accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json"
              onChange={handleFilePick}
              className="hidden"
            />
          </label>

          <button
            type="button"
            disabled={isBusy}
            onClick={onRunDeepAnalysis}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            <ScanSearch className="h-3.5 w-3.5" />
            {deepAnalyzed ? 'Rà soát chuyên sâu lại' : 'Phân tích kỹ (+ Bóc tách đính kèm)'}
          </button>
        </div>
      </div>

      {attachments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
          Email này chưa có tệp đính kèm. Bạn có thể bấm <strong>+ Đính kèm file</strong> để nạp PDF / DOCX / XLSX từ máy cho AI đọc và bóc tách task chi tiết.
        </div>
      ) : (
        <div className="space-y-2.5">
          {attachments.map((att) => {
            const { Icon, color } = getFileIcon(att.filename);
            const insight = insightByName.get(att.filename);
            const isExpanded = Boolean(expandedIds[att.id]);

            return (
              <div
                key={att.id}
                className={`rounded-xl border transition ${
                  insight?.matchedStudentNote
                    ? 'border-emerald-300 bg-emerald-50/30'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${color}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-900">{att.filename}</div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        {att.sizeBytes && <span>{formatBytes(att.sizeBytes)}</span>}
                        {att.extractionNote && <span>• {att.extractionNote}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {att.extractionStatus === 'extracting' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                        <Loader2 className="h-3 w-3 animate-spin" /> Đang đọc...
                      </span>
                    )}
                    {att.extractionStatus === 'extracted' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" /> Đã bóc tách
                      </span>
                    )}
                    {att.extractionStatus === 'pending' && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                        Chưa đọc sâu
                      </span>
                    )}
                    {(att.extractionStatus === 'error' || att.extractionStatus === 'unsupported') && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        <AlertCircle className="h-3 w-3" /> Lưu ý
                      </span>
                    )}

                    {att.extractedText && att.extractionStatus === 'extracted' && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(att.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        {isExpanded ? 'Ẩn văn bản' : 'Xem nội dung'}
                      </button>
                    )}
                  </div>
                </div>

                {/* AI Insights specifically from this attachment */}
                {insight && (
                  <div className="border-t border-slate-200/80 bg-white/80 px-3.5 py-2.5 space-y-2 text-xs">
                    {insight.matchedStudentNote && (
                      <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 font-semibold text-emerald-900">
                        <Target className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        <span>{insight.matchedStudentNote}</span>
                      </div>
                    )}

                    {insight.deadlinesFound.length > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1 text-[11px] font-bold text-rose-700">
                          <CalendarClock className="h-3.5 w-3.5" /> Mốc thời gian ẩn tìm thấy trong tệp:
                        </div>
                        <ul className="space-y-0.5 pl-5 list-disc text-[11px] text-slate-700">
                          {insight.deadlinesFound.map((dl, idx) => (
                            <li key={idx}>{dl}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {insight.extractedTasks.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-bold text-indigo-800">
                          Yêu cầu / Quy định bóc tách từ tệp:
                        </div>
                        <ul className="space-y-0.5 pl-5 list-disc text-[11px] text-slate-700">
                          {insight.extractedTasks.map((t, idx) => (
                            <li key={idx}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* Raw extracted text preview */}
                {isExpanded && att.extractedText && (
                  <div className="border-t border-slate-200 bg-slate-900 p-3 rounded-b-xl">
                    <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-200">
                      {att.extractedText}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
