import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_APP_SETTINGS } from '../data/ftuDemoEmails';
import {
  base64ToArrayBuffer,
  extractTextFromFileBuffer,
  normalizeLegacyAttachments,
  parseUploadedAttachmentFile,
} from '../services/attachmentParser';
import {
  clearCachedGmailToken,
  connectGoogleGmailOAuth,
  createGmailDraft,
  downloadGmailAttachmentBuffer,
  fetchFromImapBridge,
  fetchGmailMessages,
  getCachedGmailToken,
  parseEmlFile,
} from '../services/emailService';
import { extractAllLinksFromEmail, inspectLinkViaBridge } from '../services/linkExtractor';
import { analyzeEmailAndPlanAgents, executeSubAgentTask } from '../services/llmService';
import type {
  AppSettings,
  ApprovalRequest,
  AuditLogEntry,
  EmailAttachment,
  EmailLink,
  EmailMessage,
  FTUStudentProfile,
  PersonalDataField,
  SpawnedSubAgent,
  SubAgentRoleType,
} from '../types/agent';
import {
  applyEditedFieldsToProfile,
  getProfileValue,
  isEditablePersonalField,
  PERSONAL_DATA_LABELS,
} from '../utils/piiGuard';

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

function loadRealEmailsOnly(): EmailMessage[] {
  const stored = loadJson<any[]>(STORAGE_KEYS.emails, []);
  return stored
    .filter((e) => e && e.source !== 'demo' && !String(e.id || '').startsWith('ftu-mail-'))
    .map((e) => ({
      ...e,
      attachments: normalizeLegacyAttachments(e.attachments),
    }));
}

const LEGACY_MOCK_VALUES = new Set([
  'Nguyễn Minh Anh',
  '2311110042',
  'k62.2311110042@ftu.edu.vn',
  'Gửi từ k62.2311110042@ftu.edu.vn',
  '0984123456',
  '001205018294',
  'Khoa Kinh tế Quốc tế',
  'Anh 02 - K62 - KTQT',
  'BIDV Chi nhánh Đông Đô',
  '12510001849203',
  'BIDV Chi nhánh Đông Đô - 12510001849203',
  '3.78 / 4.00',
  '92 / 100 (Xuất sắc)',
]);

function scrubMockString(val?: string): string {
  if (!val) return '';
  return LEGACY_MOCK_VALUES.has(val.trim()) ? '' : val;
}

function loadRealProfile(): FTUStudentProfile {
  const stored = loadJson<Partial<FTUStudentProfile>>(STORAGE_KEYS.profile, {});
  return {
    fullName: scrubMockString(stored.fullName),
    studentId: scrubMockString(stored.studentId),
    ftuEmail: scrubMockString(stored.ftuEmail),
    phone: scrubMockString(stored.phone),
    citizenId: scrubMockString(stored.citizenId),
    faculty: scrubMockString(stored.faculty),
    className: scrubMockString(stored.className),
    bankName: scrubMockString(stored.bankName),
    bankAccount: scrubMockString(stored.bankAccount),
    gpa: scrubMockString(stored.gpa),
    drlScore: scrubMockString(stored.drlScore),
  };
}

function loadSanitizedApprovals(): ApprovalRequest[] {
  const stored = loadJson<ApprovalRequest[]>(STORAGE_KEYS.approvals, []);
  return stored
    .filter((a) => !String(a.emailId || '').startsWith('ftu-mail-'))
    .map((a) => {
      const cleanedFields: Record<string, string> = {};
      Object.entries(a.editableFields || {}).forEach(([k, v]) => {
        if (k === 'externalEmailSend') return;
        cleanedFields[k] = scrubMockString(v);
      });
      return { ...a, editableFields: cleanedFields };
    });
}

export function useAgentOrchestrator() {
  const [emails, setEmails] = useState<EmailMessage[]>(loadRealEmailsOnly);
  const [profile, setProfile] = useState<FTUStudentProfile>(loadRealProfile);
  const [settings, setSettingsState] = useState<AppSettings>(() => ({
    ...DEFAULT_APP_SETTINGS,
    ...loadJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {}),
  }));
  const [approvals, setApprovals] = useState<ApprovalRequest[]>(loadSanitizedApprovals);
  const [llmWarning, setLlmWarning] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    loadJson(STORAGE_KEYS.auditLogs, [
      {
        id: 'audit-init',
        timestamp: new Date().toISOString(),
        actor: 'orchestrator',
        action: 'Khởi động FTU Email Multi-Agent (Chế độ Email thật)',
        detail: 'Sẵn sàng kết nối trực tiếp Email FTU (Gmail OAuth / IMAP), phân tích file đính kèm và bảo vệ dữ liệu cá nhân (HITL).',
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
  // Keep IMAP app password strictly in memory for the current tab session (never persisted to localStorage)
  const sessionImapPasswordRef = useRef<string>('');
  const [hasSessionImapAuth, setHasSessionImapAuth] = useState(false);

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
      const completedArtifacts: Array<{ agentName: string; title: string; content: string }> = [];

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

        await delay(260);

        if (agent.requiresApproval) {
          hasPendingApproval = true;
          const currentProfile = profileRef.current;
          const editableFields: Record<string, string> = {};
          const rawSensitive =
            agent.sensitiveFields.length > 0
              ? agent.sensitiveFields
              : (['fullName', 'studentId', 'ftuEmail'] as PersonalDataField[]);

          rawSensitive.forEach((f) => {
            if (isEditablePersonalField(f)) {
              editableFields[f] = getProfileValue(currentProfile, f);
            }
          });

          const reqId = `apr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const fieldNames = rawSensitive.map((f) => PERSONAL_DATA_LABELS[f]?.label || f).join(', ');

          const approvalReq: ApprovalRequest = {
            id: reqId,
            emailId: emailSnapshot.id,
            subAgentId: agent.id,
            subAgentName: agent.name,
            actionTitle: `${agent.roleLabel} — ${emailSnapshot.subject}`,
            reason: `Agent con cần truy cập dữ liệu cá nhân (${fieldNames}) để hoàn thành tác vụ: ${agent.objective}`,
            sensitiveFields: [...rawSensitive],
            proposedActionType:
              agent.roleType === 'email_composer' ? 'draft_with_pii' : 'use_personal_data',
            previewContent: `Đích đến dự kiến: ${emailSnapshot.fromName} <${emailSnapshot.fromEmail}>\nMục tiêu: ${agent.objective}\nDữ liệu sẽ được chèn sau khi bạn kiểm tra, chỉnh sửa và phê duyệt.`,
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
                message: `🔒 PII Guardian tạm dừng Agent! Cần người dùng kiểm tra/chỉnh sửa & phê duyệt: ${fieldNames}.`,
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

        // Non-PII agent executes autonomously with Multi-Agent Handoff context!
        try {
          const { artifact, llmError } = await executeSubAgentTask({
            email: emailSnapshot,
            agent,
            profile: profileRef.current,
            settings: settingsRef.current,
            priorArtifacts: completedArtifacts,
          });
          if (llmError) setLlmWarning(llmError);

          completedArtifacts.push({
            agentName: agent.name,
            title: artifact.title,
            content: artifact.content,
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
                message: `Hoàn tất tác vụ${
                  completedArtifacts.length > 1 ? ' (đã kế thừa dữ liệu từ Sub-Agent trước)' : ''
                } & tạo "${artifact.title}".`,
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

  const extractAllAttachmentsForEmail = useCallback(
    async (email: EmailMessage): Promise<EmailAttachment[]> => {
      const list = email.attachments || [];
      if (list.length === 0) return [];

      const updatedList: EmailAttachment[] = [...list];

      for (let i = 0; i < updatedList.length; i++) {
        const att = updatedList[i];
        if (att.extractionStatus === 'extracted' && att.extractedText?.trim()) {
          continue;
        }

        // Mark extracting
        updatedList[i] = { ...att, extractionStatus: 'extracting', extractionNote: 'Đang đọc và bóc tách nội dung...' };
        updateEmail(email.id, (e) => ({ ...e, attachments: [...updatedList] }));

        await delay(220);

        // 1. Pre-populated text (demo attachments)
        if (att.extractedText && att.extractedText.trim()) {
          updatedList[i] = {
            ...att,
            extractionStatus: 'extracted',
            extractionNote: 'Đã bóc tách toàn bộ nội dung tệp đính kèm',
          };
          updateEmail(email.id, (e) => ({ ...e, attachments: [...updatedList] }));
          continue;
        }

        // 2. Base64 binary payload (IMAP bridge)
        if (att.base64Data) {
          const buffer = base64ToArrayBuffer(att.base64Data);
          const parsed = await extractTextFromFileBuffer(att.filename, att.mimeType, buffer);
          updatedList[i] = {
            ...att,
            extractedText: parsed.text,
            extractionStatus: parsed.status,
            extractionNote: parsed.note,
          };
          updateEmail(email.id, (e) => ({ ...e, attachments: [...updatedList] }));
          continue;
        }

        // 3. Gmail API attachment download
        if (att.gmailMessageId && att.gmailAttachmentId) {
          const token = getCachedGmailToken();
          if (!token) {
            updatedList[i] = {
              ...att,
              extractionStatus: 'error',
              extractionNote: 'Cần kết nối lại Gmail OAuth để tải tệp đính kèm này từ Gmail.',
            };
            updateEmail(email.id, (e) => ({ ...e, attachments: [...updatedList] }));
            continue;
          }
          try {
            const buffer = await downloadGmailAttachmentBuffer(
              token,
              att.gmailMessageId,
              att.gmailAttachmentId
            );
            const parsed = await extractTextFromFileBuffer(att.filename, att.mimeType, buffer);
            updatedList[i] = {
              ...att,
              extractedText: parsed.text,
              extractionStatus: parsed.status,
              extractionNote: parsed.note,
            };
          } catch (err: any) {
            updatedList[i] = {
              ...att,
              extractionStatus: 'error',
              extractionNote: err?.message || 'Không thể tải tệp đính kèm từ Gmail.',
            };
          }
          updateEmail(email.id, (e) => ({ ...e, attachments: [...updatedList] }));
          continue;
        }

        // 4. Metadata-only attachment without binary
        updatedList[i] = {
          ...att,
          extractionStatus: 'unsupported',
          extractionNote: 'Tệp này chưa có dữ liệu gốc. Hãy bấm "+ Đính kèm file" để tải file từ máy lên cho AI đọc.',
        };
        updateEmail(email.id, (e) => ({ ...e, attachments: [...updatedList] }));
      }

      return updatedList;
    },
    [updateEmail]
  );

  const extractAndInspectLinks = useCallback(
    async (emailId: string, body: string, attachments: EmailAttachment[]): Promise<EmailLink[]> => {
      const discovered = extractAllLinksFromEmail(body, attachments);
      if (discovered.length === 0) {
        updateEmail(emailId, (e) => ({ ...e, extractedLinks: [] }));
        return [];
      }

      const working = [...discovered];
      updateEmail(emailId, (e) => ({ ...e, extractedLinks: working }));

      for (let i = 0; i < working.length; i++) {
        const link = working[i];
        if (!link.isRelevantToTask) {
          working[i] = { ...link, fetchStatus: 'unavailable' };
          continue;
        }
        working[i] = { ...link, fetchStatus: 'fetching' };
        updateEmail(emailId, (e) => ({ ...e, extractedLinks: [...working] }));

        const inspected = await inspectLinkViaBridge(settingsRef.current.imapBridgeUrl, link);
        working[i] = { ...link, ...inspected };
        updateEmail(emailId, (e) => ({ ...e, extractedLinks: [...working] }));
      }
      return working;
    },
    [updateEmail]
  );

  const analyzeAndOrchestrateEmail = useCallback(
    async (emailId: string, options?: { deepMode?: boolean }) => {
      const deepMode = Boolean(options?.deepMode);
      const target = emailsRef.current.find((e) => e.id === emailId);
      if (!target) return;

      // Clear old pending approvals for this email if re-running
      setApprovals((prev) => prev.filter((a) => a.emailId !== emailId));

      // STAGE 1: Bóc tách công việc sơ bộ từ nội dung email
      updateEmail(emailId, (e) => ({
        ...e,
        isUnread: false,
        status: 'analyzing',
        deepStage: deepMode ? 'stage1_body' : 'idle',
        subAgents: [],
      }));

      appendAudit({
        actor: 'orchestrator',
        action: deepMode
          ? 'Bước 1/4: Bóc tách công việc từ nội dung Email'
          : 'Bắt đầu phân tích nhanh Email FTU',
        detail: `Đang đọc nội dung "${target.subject}" để xác định các đầu việc ban đầu và tham chiếu tới file/link.`,
        emailId,
        severity: 'info',
      });

      await delay(260);

      let enrichedTarget = target;

      // STAGE 2: Rà soát file đính kèm & đường link liên quan
      if (deepMode) {
        updateEmail(emailId, (e) => ({ ...e, deepStage: 'stage2_files_links' }));
        const extractedAtts =
          target.attachments && target.attachments.length > 0
            ? await extractAllAttachmentsForEmail(target)
            : [];

        const inspectedLinks = await extractAndInspectLinks(emailId, target.body, extractedAtts);

        enrichedTarget = {
          ...target,
          attachments: extractedAtts,
          extractedLinks: inspectedLinks,
        };

        const okAtts = extractedAtts.filter((a) => a.extractionStatus === 'extracted').length;
        const relLinks = inspectedLinks.filter((l) => l.isRelevantToTask).length;
        appendAudit({
          actor: 'orchestrator',
          action: `Bước 2/4: Rà soát ${extractedAtts.length} File & ${inspectedLinks.length} Link`,
          detail: `Đã bóc tách ${okAtts}/${extractedAtts.length} tệp đính kèm và phát hiện ${relLinks} đường link liên quan đến công việc.`,
          emailId,
          severity: okAtts > 0 || relLinks > 0 ? 'success' : 'info',
        });

        // STAGE 3: Phân tích kỹ "Cần làm gì" & "Làm như thế nào"
        updateEmail(emailId, (e) => ({ ...e, deepStage: 'stage3_what_how' }));
        appendAudit({
          actor: 'orchestrator',
          action: 'Bước 3/4: Tổng hợp phân tích "Cần làm gì & Làm như thế nào"',
          detail: 'Đang hợp nhất dữ kiện từ Email + File + Link để lập lộ trình thực hiện và chọn các Sub-Agent thực sự cần thiết.',
          emailId,
          severity: 'info',
        });
      }

      setLlmWarning(null);
      const { analysis, subAgents, llmError } = await analyzeEmailAndPlanAgents(
        enrichedTarget,
        settingsRef.current,
        {
          deepMode,
          profile: profileRef.current,
        }
      );
      if (llmError) {
        setLlmWarning(llmError);
      }

      if (!analysis.hasActionableTask) {
        updateEmail(emailId, (e) => ({
          ...e,
          attachments: enrichedTarget.attachments,
          extractedLinks: enrichedTarget.extractedLinks,
          deepStage: deepMode ? 'done' : 'idle',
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

      // STAGE 4: Khởi tạo các Sub-Agent cần thiết
      const plannedEmail: EmailMessage = {
        ...enrichedTarget,
        isUnread: false,
        deepStage: deepMode ? 'stage4_spawn_agents' : 'idle',
        status: 'planned',
        analysis,
        subAgents,
      };

      updateEmail(emailId, () => plannedEmail);

      appendAudit({
        actor: 'orchestrator',
        action: deepMode
          ? `Bước 4/4: Khởi tạo ${subAgents.length} Sub-Agent cần thiết`
          : `Đã sinh ${subAgents.length} Sub-Agent`,
        detail: `Deadline: ${analysis.deadline.displayText}. Sub-Agents: ${subAgents
          .map((s) => s.name)
          .join(', ')}.`,
        emailId,
        severity: 'info',
      });

      if (settingsRef.current.autoSpawnAgents && subAgents.length > 0) {
        await runSpawnedSubAgents(plannedEmail, subAgents);
      }

      if (deepMode) {
        updateEmail(emailId, (e) => ({ ...e, deepStage: 'done' }));
      }
    },
    [appendAudit, extractAllAttachmentsForEmail, extractAndInspectLinks, runSpawnedSubAgents, updateEmail]
  );

  const attachFilesToEmail = useCallback(
    async (emailId: string, files: File[]) => {
      if (!files.length) return;
      const parsedAtts = await Promise.all(files.map((f) => parseUploadedAttachmentFile(f)));
      updateEmail(emailId, (e) => ({
        ...e,
        attachments: [...(e.attachments || []), ...parsedAtts],
      }));
      appendAudit({
        actor: 'user',
        action: `Đính kèm ${parsedAtts.length} tệp vào email`,
        detail: `Đã bóc tách sẵn: ${parsedAtts.map((a) => `${a.filename} (${a.extractionStatus})`).join(', ')}`,
        emailId,
        severity: 'info',
      });
    },
    [appendAudit, updateEmail]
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
    async (
      requestId: string,
      editedFields: Record<string, string>,
      userNote?: string,
      saveToProfile = true
    ) => {
      const req = approvals.find((a) => a.id === requestId);
      if (!req || req.status !== 'pending') return;

      const email = emailsRef.current.find((e) => e.id === req.emailId);
      const agent = email?.subAgents.find((s) => s.id === req.subAgentId);
      if (!email || !agent) return;

      if (saveToProfile) {
        setProfile((prev) => {
          const updated = applyEditedFieldsToProfile(prev, editedFields);
          profileRef.current = updated;
          return updated;
        });
      }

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
        detail: `Cho phép ${req.subAgentName} thực thi trên email "${email.subject}".${
          saveToProfile ? ' (Đã cập nhật vào Hồ sơ FTU)' : ''
        }`,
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

      await delay(300);

      // Collect upstream completed Sub-Agent outputs for Multi-Agent Handoff
      const priorArtifacts = email.subAgents
        .filter((s) => s.id !== agent.id && s.status === 'completed' && s.artifact)
        .map((s) => ({
          agentName: s.name,
          title: s.artifact!.title,
          content: s.artifact!.content,
        }));

      const { artifact, llmError } = await executeSubAgentTask({
        email,
        agent,
        profile: profileRef.current,
        settings: settingsRef.current,
        approvedFields: editedFields,
        priorArtifacts,
        userInstruction: userNote,
      });
      if (llmError) setLlmWarning(llmError);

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
        detail: `Đã tạo "${artifact.title}" sẵn sàng để bạn chỉnh sửa hoặc gửi.`,
        emailId: email.id,
        subAgentId: agent.id,
        severity: 'success',
      });
    },
    [appendAudit, approvals, updateSubAgent]
  );

  const updateSubAgentArtifact = useCallback(
    (emailId: string, subAgentId: string, nextContent: string, nextSubject?: string) => {
      updateSubAgent(emailId, subAgentId, (a) => {
        if (!a.artifact) return a;
        return {
          ...a,
          artifact: {
            ...a.artifact,
            content: nextContent,
            metadata:
              nextSubject !== undefined
                ? { ...(a.artifact.metadata || {}), subject: nextSubject }
                : a.artifact.metadata,
          },
        };
      });
    },
    [updateSubAgent]
  );

  const refineSubAgent = useCallback(
    async (emailId: string, subAgentId: string, instruction: string) => {
      const email = emailsRef.current.find((e) => e.id === emailId);
      const agent = email?.subAgents.find((s) => s.id === subAgentId);
      if (!email || !agent || !instruction.trim()) return;

      const approvedReq = approvals.find(
        (a) => a.subAgentId === subAgentId && a.status === 'approved'
      );

      updateSubAgent(emailId, subAgentId, (a) => ({
        ...a,
        status: 'running',
        logs: [
          ...a.logs,
          {
            timestamp: new Date().toISOString(),
            level: 'info',
            message: `🔄 Đang chạy lại theo yêu cầu chỉnh sửa: "${instruction.trim()}"`,
          },
        ],
      }));

      const priorArtifacts = email.subAgents
        .filter((s) => s.id !== agent.id && s.status === 'completed' && s.artifact)
        .map((s) => ({
          agentName: s.name,
          title: s.artifact!.title,
          content: s.artifact!.content,
        }));

      const { artifact, llmError } = await executeSubAgentTask({
        email,
        agent,
        profile: profileRef.current,
        settings: settingsRef.current,
        approvedFields: approvedReq?.editableFields,
        priorArtifacts,
        userInstruction: instruction.trim(),
      });
      if (llmError) setLlmWarning(llmError);

      updateSubAgent(emailId, subAgentId, (a) => ({
        ...a,
        status: 'completed',
        artifact,
        completedAt: new Date().toISOString(),
        logs: [
          ...a.logs,
          {
            timestamp: new Date().toISOString(),
            level: 'success',
            message: `Đã cập nhật kết quả "${artifact.title}" theo yêu cầu của bạn.`,
          },
        ],
      }));
    },
    [approvals, updateSubAgent]
  );

  const spawnCustomSubAgent = useCallback(
    async (
      emailId: string,
      input: { name: string; roleType: SubAgentRoleType; objective: string; requiresApproval: boolean }
    ) => {
      const email = emailsRef.current.find((e) => e.id === emailId);
      if (!email) return;

      const roleLabels: Record<SubAgentRoleType, string> = {
        verifier: 'Rà soát tài liệu & kiểm chứng',
        policy_researcher: 'Phân tích & Lập checklist',
        calendar_scheduler: 'Lập lịch nhắc hạn (.ICS)',
        document_drafter: 'Soạn tài liệu / Đề cương',
        form_preparer: 'Chuẩn bị dữ liệu biểu mẫu',
        email_composer: 'Soạn Email phản hồi',
      };

      const newAgent: SpawnedSubAgent = {
        id: `${emailId}-custom-${Date.now()}`,
        name: input.name.trim() || 'Custom Sub-Agent',
        roleType: input.roleType,
        roleLabel: roleLabels[input.roleType] || 'Tác vụ tùy chỉnh',
        objective: input.objective.trim(),
        status: 'queued',
        requiresApproval: input.requiresApproval,
        sensitiveFields: input.requiresApproval
          ? email.analysis?.detectedPersonalDataFields.length
            ? email.analysis.detectedPersonalDataFields
            : ['fullName', 'studentId', 'ftuEmail']
          : [],
        logs: [],
      };

      const updatedEmail: EmailMessage = {
        ...email,
        subAgents: [...email.subAgents, newAgent],
      };
      updateEmail(emailId, () => updatedEmail);
      await runSpawnedSubAgents(updatedEmail, [newAgent]);
    },
    [runSpawnedSubAgents, updateEmail]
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
    (input: {
      fromName: string;
      fromEmail: string;
      subject: string;
      body: string;
      attachments?: EmailAttachment[];
    }) => {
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
        attachments: input.attachments || [],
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
        const authEmail = settingsRef.current.gmailConnectedEmail;
        if (authEmail && !profileRef.current.ftuEmail) {
          setProfile((p) => ({ ...p, ftuEmail: authEmail }));
        }
        const fetched = await fetchGmailMessages({ accessToken: token, query, maxResults: 20 });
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
              : `Đồng bộ Gmail thành công! Tải ${fetched.length} email (${addedCount} email mới).`,
        });
        appendAudit({
          actor: 'orchestrator',
          action: 'Đồng bộ Gmail FTU thành công',
          detail: `Đã tải ${fetched.length} email từ Gmail API (${query}).`,
          severity: 'success',
        });
        return fetched.length;
      } catch (err: any) {
        setGmailError(err?.message || 'Lỗi kết nối Gmail OAuth.');
        return 0;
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
      const cleanEmail = emailAddr.trim();
      const effectivePass = appPassword.trim() || sessionImapPasswordRef.current;
      if (!cleanEmail || !effectivePass) {
        setImapError('Vui lòng nhập Email FTU và Gmail App Password (16 ký tự).');
        return 0;
      }

      setIsSyncing(true);
      setImapError(null);
      setSyncSuccess(null);
      try {
        const fetched = await fetchFromImapBridge({
          bridgeUrl: settingsRef.current.imapBridgeUrl,
          email: cleanEmail,
          appPassword: effectivePass,
          limit: 20,
        });
        sessionImapPasswordRef.current = effectivePass;
        setHasSessionImapAuth(true);
        setSettings((s) => ({ ...s, imapEmail: cleanEmail }));
        if (!profileRef.current.ftuEmail) {
          setProfile((p) => ({ ...p, ftuEmail: cleanEmail }));
        }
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
          message: `Đồng bộ IMAP thành công từ ${cleanEmail}! Tải về ${fetched.length} email (${addedCount} email mới).`,
        });
        appendAudit({
          actor: 'orchestrator',
          action: 'Đồng bộ IMAP FTU thành công',
          detail: `Đã nạp ${fetched.length} email từ ${cleanEmail} qua cầu nối Python IMAP.`,
          severity: 'success',
        });
        return fetched.length;
      } catch (err: any) {
        setImapError(err?.message || 'Không thể kết nối IMAP Bridge local.');
        return 0;
      } finally {
        setIsSyncing(false);
      }
    },
    [appendAudit, setSettings]
  );

  const quickSyncActiveEmail = useCallback(async () => {
    if (getCachedGmailToken() || settingsRef.current.gmailConnectedEmail) {
      await connectAndSyncGmail('in:inbox');
      return true;
    }
    if (settingsRef.current.imapEmail && sessionImapPasswordRef.current) {
      await syncImapEmails(settingsRef.current.imapEmail, sessionImapPasswordRef.current);
      return true;
    }
    return false;
  }, [connectAndSyncGmail, syncImapEmails]);

  const clearAllLocalEmails = useCallback(() => {
    setEmails([]);
    setApprovals([]);
    setSyncSuccess(null);
    appendAudit({
      actor: 'user',
      action: 'Xóa danh sách email lưu cục bộ',
      detail: 'Đã làm sạch hộp thư cục bộ trên trình duyệt.',
      severity: 'info',
    });
  }, [appendAudit]);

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

  return {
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
  };
}
