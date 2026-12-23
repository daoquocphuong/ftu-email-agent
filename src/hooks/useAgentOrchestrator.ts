import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_APP_SETTINGS, DEFAULT_STUDENT_PROFILE, FTU_DEMO_EMAILS } from '../data/ftuDemoEmails';
import {
  clearCachedGmailToken,
  connectGoogleGmailOAuth,
  createGmailDraft,
  fetchFromImapBridge,
  fetchGmailMessages,
  getCachedGmailToken,
  parseEmlFile,
} from '../services/emailService';
import { analyzeEmailAndPlanAgents, executeSubAgentTask } from '../services/llmService';
import type {
  AppSettings,
  ApprovalRequest,
  AuditLogEntry,
  EmailMessage,
  FTUStudentProfile,
  SpawnedSubAgent,
} from '../types/agent';
import { getProfileValue, PERSONAL_DATA_LABELS } from '../utils/piiGuard';

const STORAGE_KEYS = {
  emails: 'ftu_agent_emails_v1',
  profile: 'ftu_agent_profile_v1',
  settings: 'ftu_agent_settings_v1',
  approvals: 'ftu_agent_approvals_v1',
  auditLogs: 'ftu_agent_audit_v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useAgentOrchestrator() {
  const [emails, setEmails] = useState<EmailMessage[]>(() => loadJson(STORAGE_KEYS.emails, FTU_DEMO_EMAILS));
  const [profile, setProfile] = useState<FTUStudentProfile>(() =>
    loadJson(STORAGE_KEYS.profile, DEFAULT_STUDENT_PROFILE)
  );
  const [settings, setSettingsState] = useState<AppSettings>(() => ({
    ...DEFAULT_APP_SETTINGS,
    ...loadJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {}),
  }));
  const [approvals, setApprovals] = useState<ApprovalRequest[]>(() => loadJson(STORAGE_KEYS.approvals, []));
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    loadJson(STORAGE_KEYS.auditLogs, [
      {
        id: 'audit-init',
        timestamp: new Date().toISOString(),
        actor: 'orchestrator',
        action: 'Khởi động FTU Email Multi-Agent',
        detail: 'Hệ thống sẵn sàng đọc email FTU, trích xuất deadline và bảo vệ dữ liệu cá nhân (HITL).',
        severity: 'info',
      },
    ])
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [imapError, setImapError] = useState<string | null>(null);
  const [syncSuccess, setSyncSuccess] = useState<{ source: 'gmail' | 'imap'; count: number; message: string } | null>(
    null
  );
  const [isBatchRunning, setIsBatchRunning] = useState(false);

  // Refs to access latest state inside async workflows
  const emailsRef = useRef(emails);
  const profileRef = useRef(profile);
  const settingsRef = useRef(settings);

  const setSettings = useCallback((updater: AppSettings | ((prev: AppSettings) => AppSettings)) => {
    setSettingsState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      settingsRef.current = next;
      return next;
    });
  }, []);
  useEffect(() => {
    emailsRef.current = emails;
    localStorage.setItem(STORAGE_KEYS.emails, JSON.stringify(emails));
  }, [emails]);
  useEffect(() => {
    profileRef.current = profile;
    localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
  }, [profile]);
  useEffect(() => {
    settingsRef.current = settings;
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  }, [settings]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.approvals, JSON.stringify(approvals));
  }, [approvals]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.auditLogs, JSON.stringify(auditLogs.slice(0, 100)));
  }, [auditLogs]);

  const appendAudit = useCallback(
    (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => {
      setAuditLogs((prev) => [
        {
          ...entry,
          id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 99),
      ]);
    },
    []
  );

  const updateEmail = useCallback((emailId: string, updater: (e: EmailMessage) => EmailMessage) => {
    setEmails((prev) => prev.map((e) => (e.id === emailId ? updater(e) : e)));
  }, []);

  const updateSubAgent = useCallback(
    (emailId: string, subAgentId: string, updater: (a: SpawnedSubAgent) => SpawnedSubAgent) => {
      setEmails((prev) =>
        prev.map((e) => {
          if (e.id !== emailId) return e;
          const nextAgents = e.subAgents.map((a) => (a.id === subAgentId ? updater(a) : a));
          return { ...e, subAgents: nextAgents };
        })
      );
    },
    []
  );

  const runSpawnedSubAgents = useCallback(
    async (emailSnapshot: EmailMessage, agentsToRun: SpawnedSubAgent[]) => {
      updateEmail(emailSnapshot.id, (e) => ({ ...e, status: 'running_agents' }));

      let hasPendingApproval = false;

      for (const agent of agentsToRun) {
        const now = new Date().toISOString();
        updateSubAgent(emailSnapshot.id, agent.id, (a) => ({
          ...a,
          status: 'running',
          startedAt: now,
          logs: [
            ...a.logs,
            { timestamp: now, level: 'info', message: `Khởi chạy ${a.name} (${a.roleLabel})...` },
          ],
        }));

        await delay(380);

        if (agent.requiresApproval) {
          hasPendingApproval = true;
          const currentProfile = profileRef.current;
          const editableFields: Record<string, string> = {};
          const fieldsToInclude =
            agent.sensitiveFields.length > 0 ? agent.sensitiveFields : (['fullName', 'studentId', 'ftuEmail'] as const);

          fieldsToInclude.forEach((f) => {
            editableFields[f] = getProfileValue(currentProfile, f);
          });

          const reqId = `apr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const fieldNames = fieldsToInclude.map((f) => PERSONAL_DATA_LABELS[f]?.label || f).join(', ');

          const approvalReq: ApprovalRequest = {
            id: reqId,
            emailId: emailSnapshot.id,
            subAgentId: agent.id,
            subAgentName: agent.name,
            actionTitle: `${agent.roleLabel} — ${emailSnapshot.subject}`,
            reason: `Agent con cần truy cập dữ liệu cá nhân (${fieldNames}) để hoàn thành tác vụ: ${agent.objective}`,
            sensitiveFields: [...fieldsToInclude],
            proposedActionType:
              agent.roleType === 'email_composer' ? 'draft_with_pii' : 'use_personal_data',
            previewContent: `Đích đến dự kiến: ${emailSnapshot.fromName} <${emailSnapshot.fromEmail}>\nMục tiêu: ${agent.objective}\nDữ liệu sẽ được chèn sau khi bạn phê duyệt: ${fieldNames}.`,
            editableFields,
            status: 'pending',
            createdAt: new Date().toISOString(),
          };

          setApprovals((prev) => [approvalReq, ...prev.filter((p) => p.subAgentId !== agent.id)]);

          updateSubAgent(emailSnapshot.id, agent.id, (a) => ({
            ...a,
            status: 'awaiting_approval',
            approvalRequestId: reqId,
            logs: [
              ...a.logs,
              {
                timestamp: new Date().toISOString(),
                level: 'security',
                message: `🔒 PII Guardian tạm dừng Agent! Cần người dùng phê duyệt truy cập: ${fieldNames}.`,
              },
            ],
          }));

          appendAudit({
            actor: 'pii_guard',
            action: 'Chặn & Yêu cầu phê duyệt dữ liệu cá nhân',
            detail: `${agent.name} yêu cầu dùng [${fieldNames}] cho email "${emailSnapshot.subject}".`,
            emailId: emailSnapshot.id,
            subAgentId: agent.id,
            severity: 'warning',
          });
          continue;
        }

        // Non-PII agent executes autonomously!
        try {
          const artifact = await executeSubAgentTask({
            email: emailSnapshot,
            agent,
            profile: profileRef.current,
            settings: settingsRef.current,
          });

          updateSubAgent(emailSnapshot.id, agent.id, (a) => ({
            ...a,
            status: 'completed',
            artifact,
            completedAt: new Date().toISOString(),
            logs: [
              ...a.logs,
              {
                timestamp: new Date().toISOString(),
                level: 'success',
                message: `Hoàn tất tác vụ & tạo kết quả "${artifact.title}".`,
              },
            ],
          }));

          appendAudit({
            actor: 'sub_agent',
            action: `${agent.name} hoàn thành tự động`,
            detail: `Đã sinh kết quả "${artifact.title}" (không đụng dữ liệu cá nhân).`,
            emailId: emailSnapshot.id,
            subAgentId: agent.id,
            severity: 'success',
          });
        } catch (err: any) {
          updateSubAgent(emailSnapshot.id, agent.id, (a) => ({
            ...a,
            status: 'failed',
            logs: [
              ...a.logs,
              {
                timestamp: new Date().toISOString(),
                level: 'warn',
                message: `Lỗi thực thi: ${err?.message || 'Không xác định'}`,
              },
            ],
          }));
        }
      }

      updateEmail(emailSnapshot.id, (e) => ({
        ...e,
        status: hasPendingApproval ? 'awaiting_approval' : 'completed',
      }));
    },
    [appendAudit, updateEmail, updateSubAgent]
  );

  const analyzeAndOrchestrateEmail = useCallback(
    async (emailId: string) => {
      const target = emailsRef.current.find((e) => e.id === emailId);
      if (!target) return;

      // Clear old pending approvals for this email if re-running
      setApprovals((prev) => prev.filter((a) => a.emailId !== emailId));

      updateEmail(emailId, (e) => ({
        ...e,
        isUnread: false,
        status: 'analyzing',
        subAgents: [],
      }));

      appendAudit({
        actor: 'orchestrator',
        action: 'Bắt đầu phân tích Email FTU',
        detail: `Đang quét công việc, deadline và dữ liệu nhạy cảm trong "${target.subject}".`,
        emailId,
        severity: 'info',
      });

      await delay(350);

      const { analysis, subAgents } = await analyzeEmailAndPlanAgents(target, settingsRef.current);

      if (!analysis.hasActionableTask) {
        updateEmail(emailId, (e) => ({
          ...e,
          status: 'no_action',
          analysis,
          subAgents: [],
        }));
        appendAudit({
          actor: 'orchestrator',
          action: 'Không có công việc cần xử lý',
          detail: `"${target.subject}" được phân loại là thông tin tham khảo.`,
          emailId,
          severity: 'info',
        });
        return;
      }

      const plannedEmail: EmailMessage = {
        ...target,
        isUnread: false,
        status: 'planned',
        analysis,
        subAgents,
      };

      updateEmail(emailId, () => plannedEmail);

      appendAudit({
        actor: 'orchestrator',
        action: `Đã sinh ${subAgents.length} Sub-Agent chuyên trách`,
        detail: `Deadline: ${analysis.deadline.displayText}. Danh sách Agent: ${subAgents.map((s) => s.name).join(', ')}.`,
        emailId,
        severity: 'info',
      });

      if (settingsRef.current.autoSpawnAgents && subAgents.length > 0) {
        await runSpawnedSubAgents(plannedEmail, subAgents);
      }
    },
    [appendAudit, runSpawnedSubAgents, updateEmail]
  );

  const analyzeAllUnprocessed = useCallback(async () => {
    setIsBatchRunning(true);
    try {
      const targets = emailsRef.current.filter((e) => e.status === 'unprocessed');
      for (const email of targets) {
        await analyzeAndOrchestrateEmail(email.id);
      }
    } finally {
      setIsBatchRunning(false);
    }
  }, [analyzeAndOrchestrateEmail]);

  const approveRequest = useCallback(
    async (requestId: string, editedFields: Record<string, string>, userNote?: string) => {
      const req = approvals.find((a) => a.id === requestId);
      if (!req || req.status !== 'pending') return;

      const email = emailsRef.current.find((e) => e.id === req.emailId);
      const agent = email?.subAgents.find((s) => s.id === req.subAgentId);
      if (!email || !agent) return;

      const decidedAt = new Date().toISOString();
      setApprovals((prev) =>
        prev.map((a) =>
          a.id === requestId
            ? { ...a, status: 'approved', editableFields: editedFields, decidedAt, userNote }
            : a
        )
      );

      appendAudit({
        actor: 'user',
        action: 'Người dùng PHÊ DUYỆT dùng dữ liệu cá nhân',
        detail: `Cho phép ${req.subAgentName} thực thi trên email "${email.subject}".`,
        emailId: email.id,
        subAgentId: agent.id,
        severity: 'success',
      });

      updateSubAgent(email.id, agent.id, (a) => ({
        ...a,
        status: 'approved_running',
        logs: [
          ...a.logs,
          {
            timestamp: decidedAt,
            level: 'success',
            message: '✅ Người dùng đã phê duyệt dữ liệu cá nhân. Tiếp tục thực thi tác vụ...',
          },
        ],
      }));

      await delay(420);

      const artifact = await executeSubAgentTask({
        email,
        agent,
        profile: profileRef.current,
        settings: settingsRef.current,
        approvedFields: editedFields,
      });

      updateSubAgent(email.id, agent.id, (a) => ({
        ...a,
        status: 'completed',
        artifact,
        completedAt: new Date().toISOString(),
        logs: [
          ...a.logs,
          {
            timestamp: new Date().toISOString(),
            level: 'success',
            message: `Hoàn tất tác vụ sau phê duyệt! Đã tạo "${artifact.title}".`,
          },
        ],
      }));

      // Recompute parent email status
      setEmails((prev) =>
        prev.map((e) => {
          if (e.id !== email.id) return e;
          const stillWaiting = e.subAgents.some(
            (s) => s.id !== agent.id && s.status === 'awaiting_approval'
          );
          return {
            ...e,
            status: stillWaiting ? 'awaiting_approval' : 'completed',
          };
        })
      );

      appendAudit({
        actor: 'sub_agent',
        action: `${agent.name} hoàn tất sau phê duyệt`,
        detail: `Đã tạo "${artifact.title}" sẵn sàng để bạn kiểm tra hoặc tạo Gmail Draft.`,
        emailId: email.id,
        subAgentId: agent.id,
        severity: 'success',
      });
    },
    [appendAudit, approvals, updateSubAgent]
  );

  const rejectRequest = useCallback(
    (requestId: string, userNote?: string) => {
      const req = approvals.find((a) => a.id === requestId);
      if (!req || req.status !== 'pending') return;

      const decidedAt = new Date().toISOString();
      setApprovals((prev) =>
        prev.map((a) => (a.id === requestId ? { ...a, status: 'rejected', decidedAt, userNote } : a))
      );

      updateSubAgent(req.emailId, req.subAgentId, (a) => ({
        ...a,
        status: 'rejected',
        completedAt: decidedAt,
        logs: [
          ...a.logs,
          {
            timestamp: decidedAt,
            level: 'warn',
            message: `⛔ Người dùng đã từ chối cấp quyền dữ liệu cá nhân.${userNote ? ` Lý do: ${userNote}` : ''}`,
          },
        ],
      }));

      setEmails((prev) =>
        prev.map((e) => {
          if (e.id !== req.emailId) return e;
          const stillWaiting = e.subAgents.some(
            (s) => s.id !== req.subAgentId && s.status === 'awaiting_approval'
          );
          return { ...e, status: stillWaiting ? 'awaiting_approval' : 'completed' };
        })
      );

      appendAudit({
        actor: 'user',
        action: 'Người dùng TỪ CHỐI cấp dữ liệu cá nhân',
        detail: `Đã chặn ${req.subAgentName} sử dụng thông tin cá nhân.`,
        emailId: req.emailId,
        subAgentId: req.subAgentId,
        severity: 'danger',
      });
    },
    [appendAudit, approvals, updateSubAgent]
  );

  const addManualEmail = useCallback(
    (input: { fromName: string; fromEmail: string; subject: string; body: string }) => {
      const newEmail: EmailMessage = {
        id: `manual-${Date.now()}`,
        source: 'manual',
        fromName: input.fromName.trim() || 'Phòng ban FTU',
        fromEmail: input.fromEmail.trim() || 'thongbao@ftu.edu.vn',
        toEmail: profileRef.current.ftuEmail,
        subject: input.subject.trim() || 'Email FTU mới',
        receivedAt: new Date().toISOString(),
        snippet: input.body.trim().slice(0, 150),
        body: input.body.trim(),
        isUnread: true,
        status: 'unprocessed',
        subAgents: [],
      };
      setEmails((prev) => [newEmail, ...prev]);
      appendAudit({
        actor: 'user',
        action: 'Nhập Email FTU thủ công',
        detail: `Đã thêm email "${newEmail.subject}" vào hộp thư để AI phân tích.`,
        emailId: newEmail.id,
        severity: 'info',
      });
      return newEmail.id;
    },
    [appendAudit]
  );

  const importEmlFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = parseEmlFile(text, file.name);
      setEmails((prev) => [parsed, ...prev]);
      appendAudit({
        actor: 'user',
        action: 'Import tệp .EML',
        detail: `Đã nạp "${parsed.subject}" từ tệp ${file.name}.`,
        emailId: parsed.id,
        severity: 'info',
      });
      return parsed.id;
    },
    [appendAudit]
  );

  const connectAndSyncGmail = useCallback(
    async (query = 'in:inbox') => {
      setIsSyncing(true);
      setGmailError(null);
      setSyncSuccess(null);
      try {
        let token = getCachedGmailToken();
        if (!token) {
          const auth = await connectGoogleGmailOAuth(
            settingsRef.current.googleClientId,
            settingsRef.current.gmailIncludeCompose
          );
          token = auth.accessToken;
          setSettings((s) => ({ ...s, gmailConnectedEmail: auth.emailAddress }));
        }
        const fetched = await fetchGmailMessages({ accessToken: token, query, maxResults: 15 });
        let addedCount = 0;
        setEmails((prev) => {
          const existingIds = new Set(prev.map((e) => e.id));
          const uniqueNew = fetched.filter((f) => !existingIds.has(f.id));
          addedCount = uniqueNew.length;
          return [...uniqueNew, ...prev];
        });
        setSyncSuccess({
          source: 'gmail',
          count: fetched.length,
          message:
            fetched.length === 0
              ? `Kết nối Gmail thành công (${settingsRef.current.gmailConnectedEmail || 'FTU'}), nhưng bộ lọc "${query}" không khớp email nào. Hãy thử bộ lọc "in:inbox" hoặc để trống.`
              : `Đồng bộ Gmail thành công! Tìm thấy ${fetched.length} email (${addedCount} email mới thêm vào Hộp thư).`,
        });
        appendAudit({
          actor: 'orchestrator',
          action: 'Đồng bộ Gmail FTU thành công',
          detail: `Đã tải ${fetched.length} email từ Gmail API (${query}).`,
          severity: 'success',
        });
      } catch (err: any) {
        setGmailError(err?.message || 'Lỗi kết nối Gmail OAuth.');
      } finally {
        setIsSyncing(false);
      }
    },
    [appendAudit, setSettings]
  );

  const disconnectGmail = useCallback(() => {
    clearCachedGmailToken();
    setGmailError(null);
    setSyncSuccess(null);
    setSettings((s) => ({ ...s, gmailConnectedEmail: '' }));
  }, [setSettings]);

  const syncImapEmails = useCallback(
    async (emailAddr: string, appPassword: string) => {
      setIsSyncing(true);
      setImapError(null);
      setSyncSuccess(null);
      try {
        const fetched = await fetchFromImapBridge({
          bridgeUrl: settingsRef.current.imapBridgeUrl,
          email: emailAddr,
          appPassword,
          limit: 15,
        });
        let addedCount = 0;
        setEmails((prev) => {
          const existingIds = new Set(prev.map((e) => e.id));
          const uniqueNew = fetched.filter((f) => !existingIds.has(f.id));
          addedCount = uniqueNew.length;
          return [...uniqueNew, ...prev];
        });
        setSyncSuccess({
          source: 'imap',
          count: fetched.length,
          message: `Đồng bộ IMAP thành công từ ${emailAddr}! Tải về ${fetched.length} email (${addedCount} email mới).`,
        });
        appendAudit({
          actor: 'orchestrator',
          action: 'Đồng bộ IMAP FTU thành công',
          detail: `Đã nạp ${fetched.length} email từ cầu nối Python IMAP.`,
          severity: 'success',
        });
      } catch (err: any) {
        setImapError(err?.message || 'Không thể kết nối IMAP Bridge local.');
      } finally {
        setIsSyncing(false);
      }
    },
    [appendAudit]
  );

  const clearDemoEmails = useCallback(() => {
    setEmails((prev) => prev.filter((e) => e.source !== 'demo'));
  }, []);

  const pushDraftToGmail = useCallback(
    async (to: string, subject: string, body: string) => {
      const token = getCachedGmailToken();
      if (!token) {
        throw new Error('Bạn chưa kết nối Gmail OAuth. Hãy kết nối trong mục Cài đặt hoặc dùng nút "Mở trong Gmail".');
      }
      const res = await createGmailDraft({ accessToken: token, to, subject, body });
      appendAudit({
        actor: 'user',
        action: 'Tạo Gmail Draft thành công',
        detail: `Đã lưu nháp "${subject}" tới ${to} trên tài khoản Gmail FTU (Draft ID: ${res.id}).`,
        severity: 'success',
      });
      return res;
    },
    [appendAudit]
  );

  const resetDemoWorkspace = useCallback(() => {
    setEmails(FTU_DEMO_EMAILS);
    setApprovals([]);
    setAuditLogs([
      {
        id: `audit-reset-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: 'user',
        action: 'Khôi phục dữ liệu mẫu FTU',
        detail: 'Đã đặt lại 6 email mẫu Đại học Ngoại thương về trạng thái chưa xử lý.',
        severity: 'info',
      },
    ]);
  }, []);

  return {
    emails,
    profile,
    setProfile,
    settings,
    setSettings,
    approvals,
    auditLogs,
    isSyncing,
    gmailError,
    imapError,
    syncSuccess,
    isBatchRunning,
    analyzeAndOrchestrateEmail,
    analyzeAllUnprocessed,
    runSpawnedSubAgents,
    approveRequest,
    rejectRequest,
    addManualEmail,
    importEmlFile,
    connectAndSyncGmail,
    disconnectGmail,
    syncImapEmails,
    pushDraftToGmail,
    clearDemoEmails,
    resetDemoWorkspace,
  };
}
