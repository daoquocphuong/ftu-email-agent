import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileText,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Lock,
  Mail,
  MailPlus,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  ScanSearch,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { AddEmailModal } from './components/AddEmailModal';
import { ApprovalCard } from './components/ApprovalModal';
import { AttachmentInspector } from './components/AttachmentInspector';
import { DeepAnalysisPanel } from './components/DeepAnalysisPanel';
import { DirectEmailConnectPanel } from './components/DirectEmailConnectPanel';
import {
  CATEGORY_META,
  EMAIL_STATUS_META,
  formatShortDateTime,
  getDeadlineCountdown,
  PRIORITY_META,
} from './components/BadgeHelpers';
import { ProfileVaultView } from './components/ProfileVaultView';
import { SettingsView } from './components/SettingsView';
import { SubAgentCard } from './components/SubAgentCard';
import { useAgentOrchestrator } from './hooks/useAgentOrchestrator';
import type { SubAgentRoleType } from './types/agent';
import { downloadTextFile, generateIcsContent } from './utils/icsExport';
import { PERSONAL_DATA_LABELS } from './utils/piiGuard';

type NavTab = 'workspace' | 'dashboard' | 'approvals' | 'deadlines' | 'profile' | 'settings';

export function App() {
  const orchestrator = useAgentOrchestrator();
  const {
    emails,
    profile,
    setProfile,
    settings,
    setSettings,
    approvals,
    auditLogs,
    isSyncing,
    hasSessionImapAuth,
    gmailError,
    imapError,
    llmWarning,
    setLlmWarning,
    syncSuccess,
    isBatchRunning,
    analyzeAndOrchestrateEmail,
    analyzeAllUnprocessed,
    attachFilesToEmail,
    runSpawnedSubAgents,
    approveRequest,
    rejectRequest,
    updateSubAgentArtifact,
    refineSubAgent,
    spawnCustomSubAgent,
    addManualEmail,
    importEmlFile,
    connectAndSyncGmail,
    disconnectGmail,
    syncImapEmails,
    quickSyncActiveEmail,
    pushDraftToGmail,
    clearAllLocalEmails,
  } = orchestrator;

  const [activeTab, setActiveTab] = useState<NavTab>('workspace');
  const [selectedEmailId, setSelectedEmailId] = useState<string>(emails[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'actionable' | 'approval' | 'unprocessed'>('all');
  const [showRawBody, setShowRawBody] = useState(true);
  const [showAddEmailModal, setShowAddEmailModal] = useState(false);
  const [activeApprovalModalId, setActiveApprovalModalId] = useState<string | null>(null);
  const [showCustomAgentForm, setShowCustomAgentForm] = useState(false);
  const [customAgentName, setCustomAgentName] = useState('');
  const [customAgentRole, setCustomAgentRole] = useState<SubAgentRoleType>('document_drafter');
  const [customAgentObjective, setCustomAgentObjective] = useState('');
  const [customAgentNeedsPii, setCustomAgentNeedsPii] = useState(false);

  const pendingApprovals = useMemo(() => approvals.filter((a) => a.status === 'pending'), [approvals]);
  const selectedEmail = useMemo(
    () => emails.find((e) => e.id === selectedEmailId) || emails[0] || null,
    [emails, selectedEmailId]
  );

  const filteredEmails = useMemo(() => {
    return emails.filter((e) => {
      if (statusFilter === 'actionable' && !e.analysis?.hasActionableTask) return false;
      if (statusFilter === 'approval' && e.status !== 'awaiting_approval') return false;
      if (statusFilter === 'unprocessed' && e.status !== 'unprocessed') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          e.subject.toLowerCase().includes(q) ||
          e.fromName.toLowerCase().includes(q) ||
          e.body.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [emails, searchQuery, statusFilter]);

  const metrics = useMemo(() => {
    const actionable = emails.filter((e) => e.analysis?.hasActionableTask).length;
    const totalSubAgents = emails.reduce((acc, e) => acc + e.subAgents.length, 0);
    const completedAgents = emails.reduce(
      (acc, e) => acc + e.subAgents.filter((s) => s.status === 'completed').length,
      0
    );
    const unprocessed = emails.filter((e) => e.status === 'unprocessed').length;
    const deadlines = emails
      .filter((e) => e.analysis?.hasActionableTask && e.analysis?.deadline?.hasDeadline)
      .sort((a, b) => {
        const ta = new Date(a.analysis?.deadline?.isoDate || '2099-01-01').getTime();
        const tb = new Date(b.analysis?.deadline?.isoDate || '2099-01-01').getTime();
        return ta - tb;
      });
    return { actionable, totalSubAgents, completedAgents, unprocessed, deadlines };
  }, [emails]);

  const activeApprovalModal = useMemo(
    () => approvals.find((a) => a.id === activeApprovalModalId) || null,
    [approvals, activeApprovalModalId]
  );

  const engineBadge =
    settings.aiProvider === 'gemini' && settings.geminiApiKey
      ? `Gemini (${settings.geminiModel})`
      : settings.aiProvider === 'openai' && settings.openaiApiKey
      ? `OpenAI (${settings.openaiModel})`
      : 'Local FTU AI Engine';

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Inbox; badge?: number }> = [
    { id: 'workspace', label: 'Hộp thư & Multi-Agent', icon: Inbox, badge: metrics.unprocessed || undefined },
    {
      id: 'approvals',
      label: 'Phê duyệt PII (HITL)',
      icon: ShieldAlert,
      badge: pendingApprovals.length || undefined,
    },
    { id: 'deadlines', label: 'Lịch Deadline FTU', icon: CalendarClock, badge: metrics.deadlines.length || undefined },
    { id: 'dashboard', label: 'Tổng quan & Audit', icon: LayoutDashboard },
    { id: 'profile', label: 'Hồ sơ Sinh viên FTU', icon: UserCheck },
    { id: 'settings', label: 'Cài đặt & Kết nối', icon: Settings },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:flex-row">
      {/* Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:h-screen lg:sticky lg:top-0 lg:w-68 lg:border-r lg:border-b-0">
        {/* FTU Brand */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-700 to-red-900 text-white shadow-sm">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-extrabold tracking-tight text-slate-900">
              FTU Email AI Agent
            </h1>
            <p className="truncate text-[11px] font-medium text-rose-700">
              Multi-Agent & HITL Guard
            </p>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex flex-row flex-wrap gap-1 p-3 lg:flex-1 lg:flex-col lg:flex-nowrap">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const isApprovalAlert = item.id === 'approvals' && pendingApprovals.length > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-rose-700' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isApprovalAlert
                        ? 'bg-amber-500 text-white animate-pulse'
                        : active
                        ? 'bg-rose-700 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Status Card */}
        <div className="hidden border-t border-slate-200 p-4 lg:block space-y-2.5">
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200/80">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>BỘ NÃO AI</span>
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
            </div>
            <div className="mt-1 truncate text-xs font-bold text-slate-800">{engineBadge}</div>
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
              <Lock className="h-3 w-3 text-emerald-600" />
              <span>{settings.strictPiiApproval ? 'PII Approval: BẬT' : 'PII Approval: TẮT'}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 px-1 text-xs text-slate-500">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-100 font-bold text-rose-800 text-[11px]">
              {(profile.fullName || settings.gmailConnectedEmail || settings.imapEmail || 'F').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate font-semibold text-slate-800">
                {profile.fullName || settings.gmailConnectedEmail || settings.imapEmail || 'Chưa kết nối Email'}
              </div>
              <div className="truncate text-[11px] text-slate-500">
                {profile.studentId ? `${profile.studentId} • FTU` : 'Hồ sơ FTU cục bộ'}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Top Action Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-5 py-3.5 backdrop-blur-xs">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h2>
            <p className="text-xs text-slate-500">
              Đọc email FTU → Trích xuất Deadline → Tự sinh Sub-Agent → Kiểm duyệt dữ liệu cá nhân (HITL)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pendingApprovals.length > 0 && activeTab !== 'approvals' && (
              <button
                type="button"
                onClick={() => setActiveTab('approvals')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                {pendingApprovals.length} yêu cầu chờ phê duyệt
              </button>
            )}
            <button
              type="button"
              disabled={isSyncing}
              onClick={async () => {
                const synced = await quickSyncActiveEmail();
                if (!synced) setActiveTab('settings');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing
                ? 'Đang tải Email...'
                : settings.gmailConnectedEmail || hasSessionImapAuth
                ? 'Đồng bộ Email mới'
                : 'Kết nối Email FTU'}
            </button>
            <button
              type="button"
              onClick={() => setShowAddEmailModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <MailPlus className="h-4 w-4 text-rose-700" />
              Nhập Email / .EML
            </button>
            <button
              type="button"
              disabled={isBatchRunning || metrics.unprocessed === 0}
              onClick={() => {
                setActiveTab('workspace');
                analyzeAllUnprocessed();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-800 disabled:opacity-50"
            >
              {isBatchRunning ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {isBatchRunning
                ? 'Đang quét & sinh Agent...'
                : metrics.unprocessed > 0
                ? `Quét AI tất cả (${metrics.unprocessed})`
                : 'Đã quét toàn bộ hộp thư'}
            </button>
          </div>
        </header>

        {/* Tab Views */}
        <div className="flex-1 p-4 sm:p-6 space-y-4">
          {llmWarning && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <strong>AI API gặp lỗi (đang dùng tạm Local Engine):</strong> {llmWarning}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-700"
                >
                  Kiểm tra API Key
                </button>
                <button
                  type="button"
                  onClick={() => setLlmWarning(null)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Đóng
                </button>
              </div>
            </div>
          )}
          {/* ================= WORKSPACE TAB ================= */}
          {activeTab === 'workspace' && emails.length === 0 && (
            <DirectEmailConnectPanel
              settings={settings}
              defaultFtuEmail={profile.ftuEmail}
              isSyncing={isSyncing}
              gmailError={gmailError}
              imapError={imapError}
              onUpdateSettings={setSettings}
              onConnectGmail={connectAndSyncGmail}
              onSyncImap={syncImapEmails}
              onOpenManualModal={() => setShowAddEmailModal(true)}
            />
          )}

          {activeTab === 'workspace' && emails.length > 0 && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Left Column: Email List */}
              <div className="xl:col-span-4 flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="border-b border-slate-200 p-3.5 space-y-2.5 bg-slate-50/70">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Tìm kiếm email FTU, môn học, phòng ban..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: `Tất cả (${emails.length})` },
                      { id: 'unprocessed', label: `Chưa quét (${metrics.unprocessed})` },
                      { id: 'approval', label: `Chờ duyệt (${pendingApprovals.length})` },
                      { id: 'actionable', label: `Có việc (${metrics.actionable})` },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id as any)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          statusFilter === f.id
                            ? 'bg-rose-700 text-white'
                            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-slate-100 max-h-[calc(100vh-230px)] overflow-y-auto">
                  {filteredEmails.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Không tìm thấy email phù hợp bộ lọc.
                    </div>
                  ) : (
                    filteredEmails.map((email) => {
                      const isSelected = selectedEmail?.id === email.id;
                      const statusMeta = EMAIL_STATUS_META[email.status];
                      const countdown = getDeadlineCountdown(email.analysis?.deadline?.isoDate);

                      return (
                        <button
                          key={email.id}
                          type="button"
                          onClick={() => setSelectedEmailId(email.id)}
                          className={`w-full text-left p-3.5 transition ${
                            isSelected
                              ? 'bg-rose-50/70 border-l-4 border-l-rose-700'
                              : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-slate-800">
                              {email.fromName}
                            </span>
                            <span className="shrink-0 text-[10px] text-slate-400">
                              {formatShortDateTime(email.receivedAt)}
                            </span>
                          </div>
                          <div className="mt-1 line-clamp-2 text-xs font-semibold text-slate-900">
                            {email.subject}
                          </div>
                          <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">{email.snippet}</p>

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusMeta.color}`}>
                              {statusMeta.label}
                            </span>
                            {email.analysis?.priority && email.analysis.priority !== 'none' && (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  PRIORITY_META[email.analysis.priority].color
                                }`}
                              >
                                {PRIORITY_META[email.analysis.priority].label}
                              </span>
                            )}
                            {countdown && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  countdown.isUrgent
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                <Clock className="h-2.5 w-2.5" />
                                {countdown.text}
                              </span>
                            )}
                            {email.attachments && email.attachments.length > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200">
                                <Paperclip className="h-2.5 w-2.5" />
                                {email.attachments.length} tệp
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Column: Email Detail & Multi-Agent Orchestrator */}
              <div className="xl:col-span-8 space-y-5">
                {!selectedEmail ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
                    Chọn một email FTU ở danh sách bên trái để AI phân tích và sinh Sub-Agent.
                  </div>
                ) : (
                  <>
                    {/* Original Email Card */}
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 uppercase">
                              {selectedEmail.source === 'gmail'
                                ? 'Gmail API'
                                : selectedEmail.source === 'imap'
                                ? 'IMAP FTU'
                                : 'Nhập thủ công'}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                EMAIL_STATUS_META[selectedEmail.status].color
                              }`}
                            >
                              {EMAIL_STATUS_META[selectedEmail.status].label}
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-slate-900 leading-snug">
                            {selectedEmail.subject}
                          </h3>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                            <span>
                              Từ: <strong className="text-slate-700">{selectedEmail.fromName}</strong> &lt;
                              {selectedEmail.fromEmail}&gt;
                            </span>
                            <span>•</span>
                            <span>Nhận lúc: {formatShortDateTime(selectedEmail.receivedAt)}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowRawBody((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            {showRawBody ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            {showRawBody ? 'Thu gọn' : 'Xem email gốc'}
                          </button>
                          <button
                            type="button"
                            disabled={selectedEmail.status === 'analyzing' || selectedEmail.status === 'running_agents'}
                            onClick={() => analyzeAndOrchestrateEmail(selectedEmail.id, { deepMode: false })}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
                          >
                            <Sparkles className="h-4 w-4" />
                            Phân tích nhanh
                          </button>
                          <button
                            type="button"
                            disabled={selectedEmail.status === 'analyzing' || selectedEmail.status === 'running_agents'}
                            onClick={() => analyzeAndOrchestrateEmail(selectedEmail.id, { deepMode: true })}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-800 disabled:opacity-60"
                          >
                            <ScanSearch className="h-4 w-4" />
                            Phân tích kỹ hơn (4 Bước: File & Link)
                          </button>
                        </div>
                      </div>

                      {showRawBody && (
                        <div className="bg-slate-50/50 p-5 space-y-3">
                          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700">
                            {selectedEmail.body}
                          </pre>
                        </div>
                      )}
                    </div>

                    {/* Attachment Inspector & Deep Extraction Panel */}
                    <AttachmentInspector
                      attachments={selectedEmail.attachments || []}
                      insights={selectedEmail.analysis?.attachmentInsights}
                      deepAnalyzed={selectedEmail.analysis?.deepAnalyzed}
                      isBusy={selectedEmail.status === 'analyzing' || selectedEmail.status === 'running_agents'}
                      onUploadFiles={(files) => attachFilesToEmail(selectedEmail.id, files)}
                      onRunDeepAnalysis={() => analyzeAndOrchestrateEmail(selectedEmail.id, { deepMode: true })}
                    />

                    {/* 4-Stage Deep Analysis Pipeline (Body -> Files & Links -> What & How -> Spawn Sub-Agents) */}
                    <DeepAnalysisPanel
                      stage={selectedEmail.deepStage}
                      deepPlan={selectedEmail.analysis?.deepPlan}
                      links={selectedEmail.extractedLinks}
                    />

                    {/* AI Analysis Result Panel */}
                    {selectedEmail.analysis ? (
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                              <Activity className="h-4 w-4" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold text-slate-900">
                                Bước 1: Kết quả Phân tích Công việc & Deadline
                                {selectedEmail.analysis.deepAnalyzed && (
                                  <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                                    CHUYÊN SÂU + ĐÍNH KÈM
                                  </span>
                                )}
                              </h4>
                              <p className="text-[11px] text-slate-500">
                                Engine: <span className="font-mono">{selectedEmail.analysis.engineUsed}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                CATEGORY_META[selectedEmail.analysis.category].color
                              }`}
                            >
                              {CATEGORY_META[selectedEmail.analysis.category].label}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                PRIORITY_META[selectedEmail.analysis.priority].color
                              }`}
                            >
                              {PRIORITY_META[selectedEmail.analysis.priority].label}
                            </span>
                          </div>
                        </div>

                        {!selectedEmail.analysis.hasActionableTask ? (
                          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                            <div>
                              <strong>Không có công việc cần xử lý.</strong> {selectedEmail.analysis.summary}
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Summary Grid */}
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                              <div className="md:col-span-2 rounded-xl border border-rose-100 bg-rose-50/50 p-3.5">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                                  Công việc cần giải quyết
                                </div>
                                <p className="mt-1 text-sm font-semibold text-slate-900">
                                  {selectedEmail.analysis.problemStatement}
                                </p>
                                <p className="mt-1 text-xs text-slate-600">{selectedEmail.analysis.summary}</p>
                              </div>

                              <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 flex flex-col justify-between">
                                <div>
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                                    <CalendarClock className="h-3.5 w-3.5" /> Deadline
                                  </div>
                                  <div className="mt-1 text-sm font-extrabold text-indigo-950">
                                    {selectedEmail.analysis.deadline.displayText}
                                  </div>
                                  {selectedEmail.analysis.deadline.urgencyNote && (
                                    <div className="mt-1 text-xs font-medium text-indigo-700">
                                      {selectedEmail.analysis.deadline.urgencyNote}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Requirements & PII */}
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                                <div className="text-xs font-bold text-slate-800 mb-2">
                                  Đầu việc bóc tách từ Email
                                </div>
                                <ul className="space-y-1.5 text-xs text-slate-700">
                                  {selectedEmail.analysis.keyRequirements.map((req, i) => (
                                    <li key={i} className="flex items-start gap-2">
                                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[10px] font-bold text-rose-800">
                                        {i + 1}
                                      </span>
                                      <span>{req}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>

                              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 mb-2">
                                  <ShieldCheck className="h-4 w-4 text-amber-600" />
                                  Phát hiện dữ liệu cá nhân (PII Guard)
                                </div>
                                {selectedEmail.analysis.detectedPersonalDataFields.length === 0 ? (
                                  <p className="text-xs text-emerald-700">
                                    Không phát hiện yêu cầu dữ liệu cá nhân nhạy cảm. Sub-Agent có thể hoàn thành tự động.
                                  </p>
                                ) : (
                                  <div className="flex flex-wrap gap-1.5">
                                    {selectedEmail.analysis.detectedPersonalDataFields.map((f) => (
                                      <span
                                        key={f}
                                        className="rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900"
                                      >
                                        🔒 {PERSONAL_DATA_LABELS[f]?.label || f}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-700">
                          <Bot className="h-6 w-6" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">Email này chưa được AI phân tích</h4>
                          <p className="mt-1 text-xs text-slate-500">
                            Nhấn nút bên dưới để AI kiểm tra xem email có công việc/deadline không và tự động sinh các Sub-Agent chuyên trách.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => analyzeAndOrchestrateEmail(selectedEmail.id, { deepMode: false })}
                            className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
                          >
                            <Play className="h-4 w-4" />
                            Phân tích nhanh
                          </button>
                          <button
                            type="button"
                            onClick={() => analyzeAndOrchestrateEmail(selectedEmail.id, { deepMode: true })}
                            className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-rose-800"
                          >
                            <ScanSearch className="h-4 w-4" />
                            Phân tích kỹ hơn (+ Rà soát File đính kèm)
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Spawned Sub-Agents Orchestration Panel */}
                    {(selectedEmail.subAgents.length > 0 || selectedEmail.analysis) && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <div className="flex items-center gap-2">
                            <Bot className="h-5 w-5 text-rose-700" />
                            <h4 className="text-sm font-bold text-slate-900">
                              Bước 4: Các Sub-Agent chuyên trách ({selectedEmail.subAgents.length})
                            </h4>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowCustomAgentForm((v) => !v)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Plus className="h-3.5 w-3.5 text-rose-700" />
                              Tạo thêm Sub-Agent
                            </button>
                            {selectedEmail.status === 'planned' && (
                              <button
                                type="button"
                                onClick={() => runSpawnedSubAgents(selectedEmail, selectedEmail.subAgents)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                              >
                                <Play className="h-3.5 w-3.5" /> Chạy các Sub-Agent
                              </button>
                            )}
                          </div>
                        </div>

                        {showCustomAgentForm && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (!customAgentObjective.trim()) return;
                              await spawnCustomSubAgent(selectedEmail.id, {
                                name: customAgentName || 'Custom FTU Sub-Agent',
                                roleType: customAgentRole,
                                objective: customAgentObjective,
                                requiresApproval: customAgentNeedsPii,
                              });
                              setCustomAgentName('');
                              setCustomAgentObjective('');
                              setCustomAgentNeedsPii(false);
                              setShowCustomAgentForm(false);
                            }}
                            className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3 text-xs"
                          >
                            <div className="font-bold text-indigo-950">Khởi tạo thêm Sub-Agent tùy chỉnh cho email này</div>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <input
                                type="text"
                                placeholder="Tên Sub-Agent (VD: Soạn đơn xin gia hạn)"
                                value={customAgentName}
                                onChange={(e) => setCustomAgentName(e.target.value)}
                                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                              />
                              <select
                                value={customAgentRole}
                                onChange={(e) => setCustomAgentRole(e.target.value as SubAgentRoleType)}
                                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                              >
                                <option value="document_drafter">Soạn tài liệu / Đề cương / Đơn từ</option>
                                <option value="email_composer">Soạn Email phản hồi</option>
                                <option value="form_preparer">Chuẩn bị dữ liệu điền Form</option>
                                <option value="policy_researcher">Phân tích & Lập Checklist</option>
                                <option value="verifier">Kiểm tra & Rà soát File/Link</option>
                              </select>
                            </div>
                            <textarea
                              required
                              rows={2}
                              placeholder="Mô tả rõ việc Sub-Agent cần làm..."
                              value={customAgentObjective}
                              onChange={(e) => setCustomAgentObjective(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={customAgentNeedsPii}
                                  onChange={(e) => setCustomAgentNeedsPii(e.target.checked)}
                                  className="h-4 w-4 accent-amber-600"
                                />
                                <span>Yêu cầu phê duyệt dữ liệu cá nhân (HITL) trước khi chạy</span>
                              </label>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setShowCustomAgentForm(false)}
                                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-600"
                                >
                                  Hủy
                                </button>
                                <button
                                  type="submit"
                                  className="rounded-lg bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
                                >
                                  Khởi tạo & Chạy Agent
                                </button>
                              </div>
                            </div>
                          </form>
                        )}

                        <div className="space-y-3">
                          {selectedEmail.subAgents.map((agent) => (
                            <SubAgentCard
                              key={agent.id}
                              agent={agent}
                              isGmailConnected={Boolean(settings.gmailConnectedEmail)}
                              onOpenApproval={(reqId) => setActiveApprovalModalId(reqId)}
                              onPushGmailDraft={pushDraftToGmail}
                              onUpdateArtifact={(content, subject) =>
                                updateSubAgentArtifact(selectedEmail.id, agent.id, content, subject)
                              }
                              onRefineAgent={(instruction) =>
                                refineSubAgent(selectedEmail.id, agent.id, instruction)
                              }
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* ================= APPROVALS (HITL) TAB ================= */}
          {activeTab === 'approvals' && (
            <div className="mx-auto max-w-4xl space-y-5">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 flex items-start gap-3">
                <ShieldAlert className="h-6 w-6 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Hàng đợi Phê duyệt Dữ liệu Cá nhân (Human-in-the-Loop)
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    Mọi Sub-Agent khi cần đụng vào <strong>MSSV, CCCD, Số điện thoại, Số tài khoản ngân hàng, GPA</strong> hoặc <strong>soạn/gửi email dưới danh nghĩa bạn</strong> đều bị PII Guardian tự động tạm dừng tại đây để bạn kiểm tra, chỉnh sửa và quyết định.
                  </p>
                </div>
              </div>

              {approvals.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
                  <ShieldCheck className="mx-auto h-10 w-10 text-emerald-500" />
                  <p className="text-sm font-semibold text-slate-800">
                    Chưa có yêu cầu phê duyệt nào đang chờ xử lý.
                  </p>
                  <p className="text-xs text-slate-500">
                    Hãy quay lại <strong>Hộp thư & Multi-Agent</strong> và nhấn <strong>Quét AI tất cả</strong> để xem cơ chế tạm dừng phê duyệt hoạt động trên các email học bổng, đào tạo, học phí FTU.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {approvals.map((req) => (
                    <ApprovalCard
                      key={req.id}
                      request={req}
                      inline
                      onApprove={(id, edited, note, saveToProfile) =>
                        approveRequest(id, edited, note, saveToProfile)
                      }
                      onReject={(id, note) => rejectRequest(id, note)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= DEADLINES TAB ================= */}
          {activeTab === 'deadlines' && (
            <div className="mx-auto max-w-4xl space-y-4">
              {metrics.deadlines.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
                  <CalendarClock className="mx-auto h-10 w-10 text-slate-400" />
                  <p className="text-sm font-semibold text-slate-700">Chưa có Deadline nào được trích xuất.</p>
                  <p className="text-xs text-slate-500">
                    Nhấn <strong>Quét AI tất cả</strong> ở góc trên bên phải để AI trích xuất toàn bộ hạn chót từ hộp thư FTU.
                  </p>
                </div>
              ) : (
                metrics.deadlines.map((email) => {
                  const countdown = getDeadlineCountdown(email.analysis?.deadline.isoDate);
                  return (
                    <div
                      key={email.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-800 border border-rose-200">
                            <CalendarClock className="h-3.5 w-3.5" />
                            {email.analysis?.deadline.displayText}
                          </span>
                          {countdown && (
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                countdown.isUrgent ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {countdown.text}
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              EMAIL_STATUS_META[email.status].color
                            }`}
                          >
                            {EMAIL_STATUS_META[email.status].label}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900">{email.subject}</h4>
                        <p className="text-xs text-slate-600">{email.analysis?.problemStatement}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const ics = generateIcsContent({
                              title: email.subject,
                              description: email.analysis?.problemStatement || email.snippet,
                              deadlineIso: email.analysis?.deadline.isoDate,
                            });
                            downloadTextFile(`ftu-${email.id}.ics`, ics, 'text/calendar;charset=utf-8');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Tải lịch .ICS
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEmailId(email.id);
                            setActiveTab('workspace');
                          }}
                          className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Xem Sub-Agents
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ================= DASHBOARD & AUDIT TAB ================= */}
          {activeTab === 'dashboard' && (
            <div className="mx-auto max-w-5xl space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: 'Tổng Email FTU',
                    value: emails.length,
                    sub: `${metrics.unprocessed} chưa quét AI`,
                    icon: Mail,
                    color: 'bg-blue-50 text-blue-700',
                  },
                  {
                    label: 'Email có công việc',
                    value: metrics.actionable,
                    sub: `${metrics.deadlines.length} có Deadline rõ ràng`,
                    icon: FileText,
                    color: 'bg-rose-50 text-rose-700',
                  },
                  {
                    label: 'Chờ phê duyệt PII',
                    value: pendingApprovals.length,
                    sub: 'Cổng HITL bảo vệ dữ liệu',
                    icon: AlertTriangle,
                    color: 'bg-amber-50 text-amber-700',
                  },
                  {
                    label: 'Sub-Agent hoàn thành',
                    value: `${metrics.completedAgents}/${metrics.totalSubAgents}`,
                    sub: 'Tự sinh & điều phối song song',
                    icon: Bot,
                    color: 'bg-emerald-50 text-emerald-700',
                  },
                ].map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div
                      key={stat.label}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">{stat.label}</span>
                        <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${stat.color}`}>
                          <Icon className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="mt-2 text-2xl font-extrabold text-slate-900">{stat.value}</div>
                      <div className="mt-1 text-xs text-slate-500">{stat.sub}</div>
                    </div>
                  );
                })}
              </div>

              {/* Audit Trail */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 mb-3">
                  Nhật ký Hoạt động & Kiểm duyệt Bảo mật (Audit Log)
                </h3>
                <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="flex items-start justify-between gap-4 py-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              log.severity === 'warning'
                                ? 'bg-amber-100 text-amber-800'
                                : log.severity === 'success'
                                ? 'bg-emerald-100 text-emerald-800'
                                : log.severity === 'danger'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {log.actor}
                          </span>
                          <span className="font-bold text-slate-900">{log.action}</span>
                        </div>
                        <p className="text-slate-600">{log.detail}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">
                        {formatShortDateTime(log.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================= PROFILE VAULT TAB ================= */}
          {activeTab === 'profile' && <ProfileVaultView profile={profile} onSave={setProfile} />}

          {/* ================= SETTINGS TAB ================= */}
          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              defaultFtuEmail={profile.ftuEmail}
              onUpdateSettings={setSettings}
              onConnectGmail={connectAndSyncGmail}
              onDisconnectGmail={disconnectGmail}
              onSyncImap={syncImapEmails}
              onClearAllEmails={clearAllLocalEmails}
              onOpenInbox={() => setActiveTab('workspace')}
              isSyncing={isSyncing}
              gmailError={gmailError}
              imapError={imapError}
              syncSuccess={syncSuccess}
            />
          )}
        </div>
      </main>

      {/* Modals */}
      {showAddEmailModal && (
        <AddEmailModal
          onAddManual={(input) => {
            const newId = addManualEmail(input);
            setSelectedEmailId(newId);
            setActiveTab('workspace');
            setTimeout(() => analyzeAndOrchestrateEmail(newId, { deepMode: true }), 120);
          }}
          onImportEml={async (file) => {
            const newId = await importEmlFile(file);
            setSelectedEmailId(newId);
            setActiveTab('workspace');
            setTimeout(() => analyzeAndOrchestrateEmail(newId), 120);
          }}
          onClose={() => setShowAddEmailModal(false)}
        />
      )}

      {activeApprovalModal && (
        <ApprovalCard
          request={activeApprovalModal}
          onApprove={(id, edited, note, saveToProfile) => {
            approveRequest(id, edited, note, saveToProfile);
            setActiveApprovalModalId(null);
          }}
          onReject={(id, note) => {
            rejectRequest(id, note);
            setActiveApprovalModalId(null);
          }}
          onClose={() => setActiveApprovalModalId(null)}
        />
      )}
    </div>
  );
}

export default App;
