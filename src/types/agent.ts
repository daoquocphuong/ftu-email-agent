export type EmailCategory =
  | 'dao_tao'
  | 'hoc_bong_ctct'
  | 'hoc_thuat'
  | 'tai_chinh'
  | 'su_kien'
  | 'thong_tin';

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

export type EmailStatus =
  | 'unprocessed'
  | 'analyzing'
  | 'planned'
  | 'running_agents'
  | 'awaiting_approval'
  | 'completed'
  | 'no_action';

export type PersonalDataField =
  | 'fullName'
  | 'studentId'
  | 'ftuEmail'
  | 'phone'
  | 'citizenId'
  | 'faculty'
  | 'className'
  | 'bankAccount'
  | 'gpa'
  | 'drlScore'
  | 'externalEmailSend';

export interface FTUStudentProfile {
  fullName: string;
  studentId: string;
  ftuEmail: string;
  phone: string;
  citizenId: string;
  faculty: string;
  className: string;
  bankName: string;
  bankAccount: string;
  gpa: string;
  drlScore: string;
}

export interface EmailAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes?: number;
  /** Optional Gmail API identifiers for on-demand binary download */
  gmailMessageId?: string;
  gmailAttachmentId?: string;
  /** Optional base64 payload (e.g. from IMAP bridge or uploaded file) */
  base64Data?: string;
  /** Extracted plain text / CSV rows from PDF, DOCX, XLSX, TXT */
  extractedText?: string;
  extractionStatus: 'pending' | 'extracting' | 'extracted' | 'unsupported' | 'error';
  extractionNote?: string;
}

export interface AttachmentInsight {
  attachmentId: string;
  filename: string;
  summary: string;
  extractedTasks: string[];
  deadlinesFound: string[];
  piiFieldsFound: PersonalDataField[];
  matchedStudentNote?: string;
}

export type EmailLinkType =
  | 'google_form'
  | 'google_drive_doc'
  | 'ftu_portal'
  | 'meeting'
  | 'external_web';

export interface EmailLink {
  id: string;
  url: string;
  domain: string;
  type: EmailLinkType;
  typeLabel: string;
  contextSnippet: string;
  isRelevantToTask: boolean;
  relevanceReason: string;
  fetchStatus: 'pending' | 'fetching' | 'fetched' | 'login_required' | 'unavailable';
  fetchedTitle?: string;
  fetchedText?: string;
  source: 'email_body' | 'attachment';
  sourceFilename?: string;
}

export interface DeepExecutionStep {
  stepNumber: number;
  title: string;
  whatToDo: string;
  howToDo: string;
  evidenceSources: string[]; // e.g., ["Nội dung email", "File: Rubric.docx", "Link: Google Form"]
  deadline?: string;
  requiresPersonalData: boolean;
  assignedSubAgent?: string;
}

export interface DeepAnalysisPlan {
  bodyExtractedTasks: string[];
  hasRelevantFiles: boolean;
  hasRelevantLinks: boolean;
  fileAndLinkSummary: string;
  whatToDoList: string[];
  howToDoSteps: DeepExecutionStep[];
  constraintsAndRisks: string[];
  subAgentRationale: string;
}

export type DeepPipelineStage =
  | 'idle'
  | 'stage1_body'
  | 'stage2_files_links'
  | 'stage3_what_how'
  | 'stage4_spawn_agents'
  | 'done';

export interface EmailMessage {
  id: string;
  source: 'gmail' | 'imap' | 'manual';
  fromName: string;
  fromEmail: string;
  toEmail: string;
  subject: string;
  receivedAt: string; // ISO string
  snippet: string;
  body: string;
  attachments?: EmailAttachment[];
  extractedLinks?: EmailLink[];
  deepStage?: DeepPipelineStage;
  isUnread?: boolean;
  status: EmailStatus;
  analysis?: EmailAnalysis;
  subAgents: SpawnedSubAgent[];
}

export interface DeadlineInfo {
  hasDeadline: boolean;
  isoDate?: string; // e.g., "2026-12-28T17:00:00+07:00"
  displayText: string; // e.g., "17:00 ngày 28/12/2026"
  urgencyNote?: string;
}

export interface EmailAnalysis {
  hasActionableTask: boolean;
  category: EmailCategory;
  priority: TaskPriority;
  summary: string;
  problemStatement: string;
  deadline: DeadlineInfo;
  keyRequirements: string[];
  detectedPersonalDataFields: PersonalDataField[];
  attachmentInsights?: AttachmentInsight[];
  deepPlan?: DeepAnalysisPlan;
  deepAnalyzed?: boolean;
  analyzedAt: string;
  engineUsed: 'gemini' | 'openai' | 'local-engine';
}

export type SubAgentRoleType =
  | 'policy_researcher'
  | 'calendar_scheduler'
  | 'document_drafter'
  | 'email_composer'
  | 'form_preparer'
  | 'verifier';

export type SubAgentStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'approved_running'
  | 'completed'
  | 'rejected'
  | 'failed';

export interface SubAgentLog {
  timestamp: string;
  level: 'info' | 'warn' | 'success' | 'security';
  message: string;
}

export interface ApprovalRequest {
  id: string;
  emailId: string;
  subAgentId: string;
  subAgentName: string;
  actionTitle: string;
  reason: string;
  sensitiveFields: PersonalDataField[];
  proposedActionType: 'use_personal_data' | 'draft_with_pii' | 'send_email' | 'submit_form';
  previewContent: string;
  editableFields: Record<string, string>;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt?: string;
  userNote?: string;
}

export interface SubAgentArtifact {
  type: 'markdown' | 'email_draft' | 'ics_calendar' | 'checklist' | 'form_payload';
  title: string;
  content: string;
  metadata?: {
    to?: string;
    subject?: string;
    eventStartIso?: string;
    eventLocation?: string;
  };
}

export interface SpawnedSubAgent {
  id: string;
  name: string;
  roleType: SubAgentRoleType;
  roleLabel: string;
  objective: string;
  status: SubAgentStatus;
  requiresApproval: boolean;
  sensitiveFields: PersonalDataField[];
  dependsOn?: string[];
  logs: SubAgentLog[];
  artifact?: SubAgentArtifact;
  approvalRequestId?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: 'user' | 'orchestrator' | 'sub_agent' | 'pii_guard';
  action: string;
  detail: string;
  emailId?: string;
  subAgentId?: string;
  severity: 'info' | 'warning' | 'success' | 'danger';
}

export interface AppSettings {
  aiProvider: 'local' | 'gemini' | 'openai';
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  googleClientId: string;
  gmailConnectedEmail: string;
  gmailIncludeCompose: boolean;
  imapBridgeUrl: string;
  imapEmail: string;
  autoSpawnAgents: boolean;
  strictPiiApproval: boolean;
}
