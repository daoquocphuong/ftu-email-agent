import {
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Mail,
  Pencil,
  RefreshCw,
  ScanSearch,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SpawnedSubAgent } from '../types/agent';
import { downloadTextFile } from '../utils/icsExport';
import { PERSONAL_DATA_LABELS } from '../utils/piiGuard';
import { formatShortDateTime, SUB_AGENT_STATUS_META } from './BadgeHelpers';

interface SubAgentCardProps {
  agent: SpawnedSubAgent;
  onOpenApproval?: (approvalRequestId: string) => void;
  onPushGmailDraft?: (to: string, subject: string, body: string) => Promise<any>;
  onUpdateArtifact?: (content: string, subject?: string) => void;
  onRefineAgent?: (instruction: string) => Promise<void>;
  isGmailConnected: boolean;
}

function getRoleIcon(roleType: SpawnedSubAgent['roleType']) {
  switch (roleType) {
    case 'calendar_scheduler':
      return Calendar;
    case 'email_composer':
      return Mail;
    case 'document_drafter':
      return FileText;
    case 'form_preparer':
      return ShieldAlert;
    case 'verifier':
      return ScanSearch;
    default:
      return Bot;
  }
}

export function SubAgentCard({
  agent,
  onOpenApproval,
  onPushGmailDraft,
  onUpdateArtifact,
  onRefineAgent,
  isGmailConnected,
}: SubAgentCardProps) {
  const [copied, setCopied] = useState(false);
  const [draftStatus, setDraftStatus] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(agent.artifact?.content || '');
  const [editSubject, setEditSubject] = useState(agent.artifact?.metadata?.subject || '');
  const [refineInput, setRefineInput] = useState('');
  const [refining, setRefining] = useState(false);

  useEffect(() => {
    setEditContent(agent.artifact?.content || '');
    setEditSubject(agent.artifact?.metadata?.subject || '');
  }, [agent.artifact?.content, agent.artifact?.metadata?.subject]);

  const Icon = getRoleIcon(agent.roleType);
  const statusMeta = SUB_AGENT_STATUS_META[agent.status];

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveEdit = () => {
    if (onUpdateArtifact) {
      onUpdateArtifact(
        editContent,
        agent.artifact?.type === 'email_draft' ? editSubject : undefined
      );
    }
    setIsEditing(false);
  };

  const handleRefineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refineInput.trim() || !onRefineAgent) return;
    setRefining(true);
    try {
      await onRefineAgent(refineInput.trim());
      setRefineInput('');
    } finally {
      setRefining(false);
    }
  };

  const handleCreateGmailDraft = async () => {
    if (!agent.artifact?.metadata?.to || !onPushGmailDraft) return;
    setDraftStatus('saving');
    try {
      await onPushGmailDraft(
        agent.artifact.metadata.to,
        agent.artifact.metadata.subject || 'Re: FTU Email',
        agent.artifact.content
      );
      setDraftStatus('saved');
    } catch (err: any) {
      setDraftStatus(`error:${err?.message || 'Lỗi tạo nháp'}`);
    }
  };

  const gmailComposeUrl = agent.artifact?.metadata?.to
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
        agent.artifact.metadata.to
      )}&su=${encodeURIComponent(agent.artifact.metadata.subject || '')}&body=${encodeURIComponent(
        agent.artifact.content
      )}`
    : null;

  return (
    <div
      className={`rounded-2xl border bg-white p-4 transition-all ${
        agent.status === 'awaiting_approval'
          ? 'border-amber-300 ring-2 ring-amber-100'
          : agent.status === 'completed'
          ? 'border-emerald-200/90'
          : 'border-slate-200'
      }`}
    >
      {/* Top row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              agent.status === 'awaiting_approval'
                ? 'bg-amber-100 text-amber-700'
                : agent.status === 'completed'
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-slate-900">{agent.name}</h4>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {agent.roleLabel}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{agent.objective}</p>
          </div>
        </div>

        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusMeta.color}`}>
          {statusMeta.label}
        </span>
      </div>

      {/* PII Tags */}
      {agent.sensitiveFields.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
            <Lock className="h-3 w-3" /> Dữ liệu / quyền liên quan:
          </span>
          {agent.sensitiveFields.map((f) => (
            <span
              key={f}
              className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
            >
              {PERSONAL_DATA_LABELS[f]?.label || f}
            </span>
          ))}
        </div>
      )}

      {/* HITL Call to Action */}
      {agent.status === 'awaiting_approval' && agent.approvalRequestId && onOpenApproval && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Agent đã tạm dừng vì cần dữ liệu cá nhân của bạn. Mở kiểm duyệt để chỉnh sửa trực tiếp & phê duyệt!
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenApproval(agent.approvalRequestId!)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700"
          >
            <Lock className="h-3.5 w-3.5" />
            Kiểm duyệt, Chỉnh sửa & Phê duyệt
          </button>
        </div>
      )}

      {/* Generated Artifact */}
      {agent.artifact && (
        <div className="mt-3.5 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Sparkles className="h-3.5 w-3.5 text-rose-600" />
              <span>{agent.artifact.title}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {agent.artifact.type === 'ics_calendar' ? (
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `ftu-deadline-${agent.id}.ics`,
                      agent.artifact!.content,
                      'text/calendar;charset=utf-8'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải file lịch .ICS
                </button>
              ) : (
                <>
                  {onUpdateArtifact && (
                    <button
                      type="button"
                      onClick={() => (isEditing ? handleSaveEdit() : setIsEditing(true))}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        isEditing
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                      {isEditing ? 'Lưu chỉnh sửa' : 'Chỉnh sửa'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopy(agent.artifact!.content)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                    {copied ? 'Đã sao chép' : 'Sao chép'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `ftu-agent-${agent.id}.md`,
                        agent.artifact!.content,
                        'text/markdown;charset=utf-8'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Tải .MD
                  </button>
                </>
              )}

              {agent.artifact.type === 'email_draft' && gmailComposeUrl && (
                <>
                  <a
                    href={gmailComposeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Mở trên Gmail
                  </a>
                  {isGmailConnected && onPushGmailDraft && (
                    <button
                      type="button"
                      onClick={handleCreateGmailDraft}
                      disabled={draftStatus === 'saving'}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {draftStatus === 'saving'
                        ? 'Đang lưu...'
                        : draftStatus === 'saved'
                        ? 'Đã lưu Draft!'
                        : 'Lưu vào Gmail Drafts'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {draftStatus?.startsWith('error:') && (
            <div className="bg-rose-50 px-3.5 py-2 text-xs text-rose-700 border-b border-rose-200">
              {draftStatus.replace('error:', '')}
            </div>
          )}

          {agent.artifact.type === 'email_draft' && agent.artifact.metadata && (
            <div className="border-b border-slate-200 bg-slate-100/70 px-3.5 py-2 text-xs text-slate-700 space-y-1">
              <div>
                <span className="font-semibold text-slate-500">Tới:</span> {agent.artifact.metadata.to}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-500 shrink-0">Tiêu đề:</span>
                {isEditing ? (
                  <input
                    type="text"
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-rose-500 focus:outline-none"
                  />
                ) : (
                  <span className="font-semibold text-slate-900">{agent.artifact.metadata.subject}</span>
                )}
              </div>
            </div>
          )}

          {agent.artifact.type === 'ics_calendar' ? (
            <div className="p-3.5 text-xs text-slate-700 space-y-1">
              <div className="flex items-center gap-2 font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>Đã tạo tệp nhắc lịch iCalendar (.ics) kèm cảnh báo trước 24 giờ!</span>
              </div>
              <p className="text-slate-600">
                Nhấn <strong>Tải file lịch .ICS</strong> ở trên để import ngay vào Google Calendar, Apple Calendar hoặc Outlook.
              </p>
            </div>
          ) : isEditing ? (
            <div className="p-3 bg-white">
              <textarea
                rows={10}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-sans text-xs leading-relaxed text-slate-900 focus:border-rose-500 focus:outline-none"
              />
            </div>
          ) : (
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap p-3.5 font-sans text-xs leading-relaxed text-slate-800">
              {agent.artifact.content}
            </pre>
          )}

          {/* Direct Refine / Re-run instruction bar */}
          {agent.artifact.type !== 'ics_calendar' && onRefineAgent && (
            <form
              onSubmit={handleRefineSubmit}
              className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-3 py-2"
            >
              <input
                type="text"
                value={refineInput}
                onChange={(e) => setRefineInput(e.target.value)}
                placeholder="Yêu cầu Agent chỉnh sửa thêm (VD: Viết trang trọng hơn, bổ sung lý do...)..."
                className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={refining || !refineInput.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refining ? 'animate-spin' : ''}`} />
                {refining ? 'Đang viết lại...' : 'Chạy lại Agent'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Trace logs toggle */}
      {agent.logs.length > 0 && (
        <div className="mt-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-800"
          >
            <Terminal className="h-3.5 w-3.5" />
            {showLogs ? 'Ẩn nhật ký thực thi' : `Xem nhật ký thực thi (${agent.logs.length} bước)`}
          </button>
          {showLogs && (
            <div className="mt-2 space-y-1.5 rounded-xl bg-slate-900 p-3 font-mono text-[11px] text-slate-200">
              {agent.logs.map((log, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="shrink-0 text-slate-500">{formatShortDateTime(log.timestamp)}</span>
                  <span
                    className={
                      log.level === 'security'
                        ? 'text-amber-300'
                        : log.level === 'success'
                        ? 'text-emerald-300'
                        : log.level === 'warn'
                        ? 'text-rose-300'
                        : 'text-sky-200'
                    }
                  >
                    {log.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
