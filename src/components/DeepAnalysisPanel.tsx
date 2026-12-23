import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSearch,
  Link2,
  ListChecks,
  Loader2,
  Lock,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { DeepAnalysisPlan, DeepPipelineStage, EmailLink } from '../types/agent';

interface DeepAnalysisPanelProps {
  stage?: DeepPipelineStage;
  deepPlan?: DeepAnalysisPlan;
  links?: EmailLink[];
}

const STAGES: Array<{ id: DeepPipelineStage; num: number; label: string }> = [
  { id: 'stage1_body', num: 1, label: 'Bóc tách nội dung' },
  { id: 'stage2_files_links', num: 2, label: 'Rà soát File & Link' },
  { id: 'stage3_what_how', num: 3, label: 'Làm gì & Như thế nào' },
  { id: 'stage4_spawn_agents', num: 4, label: 'Sinh Sub-Agent cần thiết' },
];

function stageRank(stage?: DeepPipelineStage): number {
  switch (stage) {
    case 'stage1_body':
      return 1;
    case 'stage2_files_links':
      return 2;
    case 'stage3_what_how':
      return 3;
    case 'stage4_spawn_agents':
      return 4;
    case 'done':
      return 5;
    default:
      return 0;
  }
}

export function DeepAnalysisPanel({ stage, deepPlan, links = [] }: DeepAnalysisPanelProps) {
  const [expandedLinks, setExpandedLinks] = useState<Record<string, boolean>>({});
  const rank = stageRank(stage);

  if (rank === 0 && !deepPlan && links.length === 0) return null;

  const relevantLinks = links.filter((l) => l.isRelevantToTask);
  const otherLinks = links.filter((l) => !l.isRelevantToTask);

  return (
    <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs space-y-5">
      {/* Header & 4-Step Live Pipeline Stepper */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
            <FileSearch className="h-4 w-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              Quy trình Phân tích Chuyên sâu 4 Bước (Email → File & Link → Làm gì & Như thế nào → Sub-Agent)
            </h4>
            <p className="text-[11px] text-slate-500">
              Phân tích kỹ dữ kiện trước khi quyết định chỉ khởi tạo các Sub-Agent thực sự cần thiết
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STAGES.map((st) => {
            const isDone = rank > st.num || (rank === 0 && Boolean(deepPlan));
            const isActive = rank === st.num;
            return (
              <div
                key={st.id}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isDone
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : isActive
                    ? 'border-indigo-400 bg-indigo-50 text-indigo-900 ring-2 ring-indigo-100'
                    : 'border-slate-200 bg-slate-50 text-slate-400'
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : isActive ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
                ) : (
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-500">
                    {st.num}
                  </span>
                )}
                <span className="truncate">{st.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Stage 2: Discovered Links & Relevance */}
      {links.length > 0 && (
        <div className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-sky-950">
              <Link2 className="h-4 w-4 text-sky-600" />
              <span>
                Đường link phát hiện trong Email & Đính kèm ({relevantLinks.length} liên quan / {links.length} tổng)
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {[...relevantLinks, ...otherLinks].map((link) => {
              const expanded = Boolean(expandedLinks[link.id]);
              return (
                <div
                  key={link.id}
                  className={`rounded-xl border bg-white p-3 text-xs ${
                    link.isRelevantToTask ? 'border-sky-200' : 'border-slate-200 opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            link.isRelevantToTask
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {link.typeLabel}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {link.source === 'attachment' ? `Từ file ${link.sourceFilename}` : 'Từ nội dung email'}
                        </span>
                        {link.fetchStatus === 'fetching' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600">
                            <Loader2 className="h-3 w-3 animate-spin" /> Đang kiểm tra link...
                          </span>
                        )}
                        {link.fetchStatus === 'fetched' && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Đã đọc nội dung ✓
                          </span>
                        )}
                        {link.fetchStatus === 'login_required' && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Cần đăng nhập để mở
                          </span>
                        )}
                      </div>

                      <a
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 break-all font-mono text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        {link.url}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <p className="text-[11px] text-slate-600">{link.relevanceReason}</p>
                    </div>

                    {link.fetchedText && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLinks((prev) => ({ ...prev, [link.id]: !prev[link.id] }))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        {expanded ? 'Ẩn' : 'Xem nội dung link'}
                      </button>
                    )}
                  </div>

                  {expanded && link.fetchedText && (
                    <pre className="mt-2 max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200">
                      {link.fetchedTitle ? `[${link.fetchedTitle}]\n` : ''}
                      {link.fetchedText}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Stage 1 + Stage 3: Deep Plan (What to do & How to do it) */}
      {deepPlan && (
        <div className="space-y-4">
          {/* File & Link Relevance Summary */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 text-xs space-y-1.5">
            <div className="font-bold text-indigo-950">
              Đánh giá mối liên hệ giữa Nội dung Email ↔ File đính kèm & Đường link
            </div>
            <p className="text-slate-700 leading-relaxed">{deepPlan.fileAndLinkSummary}</p>
          </div>

          {/* Step-by-step What & How Execution Plan */}
          {deepPlan.howToDoSteps.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <ListChecks className="h-4 w-4 text-rose-700" />
                <span>Phân tích chi tiết: CẦN LÀM GÌ & LÀM NHƯ THẾ NÀO ({deepPlan.howToDoSteps.length} bước)</span>
              </div>

              <div className="space-y-2.5">
                {deepPlan.howToDoSteps.map((step) => (
                  <div
                    key={step.stepNumber}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-700 text-xs font-bold text-white">
                          {step.stepNumber}
                        </span>
                        <h5 className="text-xs font-bold text-slate-900">{step.title}</h5>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {step.deadline && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200">
                            <Clock className="h-3 w-3" /> {step.deadline}
                          </span>
                        )}
                        {step.requiresPersonalData && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            <Lock className="h-3 w-3" /> Cần duyệt PII
                          </span>
                        )}
                        {step.assignedSubAgent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                            <Bot className="h-3 w-3" /> {step.assignedSubAgent}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                      <div className="rounded-lg bg-white p-2.5 border border-slate-200/80">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700 mb-0.5">
                          Cần làm gì (What)
                        </div>
                        <p className="text-slate-800 leading-relaxed">{step.whatToDo}</p>
                      </div>
                      <div className="rounded-lg bg-white p-2.5 border border-slate-200/80">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 mb-0.5">
                          Làm như thế nào (How)
                        </div>
                        <p className="text-slate-700 leading-relaxed">{step.howToDo}</p>
                      </div>
                    </div>

                    {step.evidenceSources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] font-semibold text-slate-500">Căn cứ:</span>
                        {step.evidenceSources.map((src, idx) => (
                          <span
                            key={idx}
                            className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 border border-slate-200"
                          >
                            {src}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Constraints / Risks & Sub-Agent Rationale */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {deepPlan.constraintsAndRisks.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>Lưu ý, Ràng buộc & Rủi ro từ File/Link</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-amber-950/90 leading-relaxed">
                  {deepPlan.constraintsAndRisks.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {deepPlan.subAgentRationale && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                  <span>Quyết định sinh Sub-Agent cần thiết</span>
                </div>
                <p className="text-emerald-950/90 leading-relaxed">{deepPlan.subAgentRationale}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
