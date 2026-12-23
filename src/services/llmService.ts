import type {
  AppSettings,
  AttachmentInsight,
  DeepAnalysisPlan,
  DeepExecutionStep,
  EmailAnalysis,
  EmailCategory,
  EmailLink,
  EmailMessage,
  FTUStudentProfile,
  PersonalDataField,
  SpawnedSubAgent,
  SubAgentArtifact,
  SubAgentRoleType,
  TaskPriority,
} from '../types/agent';
import { generateIcsContent } from '../utils/icsExport';
import { detectPersonalDataInText } from '../utils/piiGuard';
import { analyzeAttachmentLocally } from './attachmentParser';
import { detectBodyReferenceHints } from './linkExtractor';

export interface PlannedAnalysisResult {
  analysis: EmailAnalysis;
  subAgents: SpawnedSubAgent[];
  llmError?: string;
}

function extractJsonBlock(text: string): any {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(candidate);
}

async function callGeminiText(apiKey: string, model: string, prompt: string, jsonMode = false): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || 'gemini-2.5-flash'
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const body: any = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2 },
  };
  if (jsonMode) {
    body.generationConfig.responseMimeType = 'application/json';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini API lỗi (${res.status}): ${err.slice(0, 220)}`);
  }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callOpenAIText(
  apiKey: string,
  baseUrl: string,
  model: string,
  prompt: string,
  jsonMode = false
): Promise<string> {
  const endpoint = `${(baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
  const payload: any = {
    model: model || 'gpt-4o-mini',
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'Bạn là Hệ thống Multi-Agent AI chuyên phân tích sâu email, file đính kèm và đường link Trường Đại học Ngoại thương (FTU). Trả lời chính xác, thực tế bằng tiếng Việt.',
      },
      { role: 'user', content: prompt },
    ],
  };
  if (jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenAI API lỗi (${res.status}): ${err.slice(0, 220)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function runActiveLLM(
  settings: AppSettings,
  prompt: string,
  jsonMode = false
): Promise<{ text: string; engine: 'gemini' | 'openai' } | null> {
  if (settings.aiProvider === 'gemini' && settings.geminiApiKey.trim()) {
    const text = await callGeminiText(settings.geminiApiKey.trim(), settings.geminiModel, prompt, jsonMode);
    return { text, engine: 'gemini' };
  }
  if (settings.aiProvider === 'openai' && settings.openaiApiKey.trim()) {
    const text = await callOpenAIText(
      settings.openaiApiKey.trim(),
      settings.openaiBaseUrl,
      settings.openaiModel,
      prompt,
      jsonMode
    );
    return { text, engine: 'openai' };
  }
  return null;
}

function buildAttachmentsPromptSection(email: EmailMessage): string {
  const extracted = (email.attachments || []).filter(
    (a) => a.extractionStatus === 'extracted' && a.extractedText?.trim()
  );
  if (extracted.length === 0) return 'Không có tệp đính kèm nào được bóc tách văn bản.';

  let budget = 10000;
  const parts: string[] = [];
  for (const att of extracted) {
    const chunk = (att.extractedText || '').slice(0, Math.min(4000, budget));
    budget -= chunk.length;
    parts.push(`[TỆP ĐÍNH KÈM: ${att.filename}]\n${chunk}`);
    if (budget <= 500) break;
  }
  return parts.join('\n\n');
}

function buildLinksPromptSection(links: EmailLink[] = []): string {
  if (links.length === 0) return 'Không phát hiện đường link liên quan trong email.';
  return links
    .slice(0, 10)
    .map((l, idx) => {
      const fetchedNote = l.fetchedText
        ? `\n  Nội dung đọc được (${l.fetchedTitle || l.domain}): ${l.fetchedText.slice(0, 800)}`
        : '';
      return `${idx + 1}. [${l.typeLabel}] ${l.url}\n  Nguồn: ${
        l.source === 'attachment' ? `File ${l.sourceFilename}` : 'Nội dung email'
      }\n  Ngữ cảnh: ${l.contextSnippet}\n  Đánh giá liên quan: ${l.relevanceReason}${fetchedNote}`;
    })
    .join('\n\n');
}

// ---------- Local 4-Stage Deep Vietnamese Analysis Engine ----------

function parseVietnameseDeadline(
  text: string
): { hasDeadline: boolean; isoDate?: string; displayText: string; urgencyNote?: string } {
  const fullMatch = text.match(
    /(?:(\d{1,2})[h:](\d{2})\s*(?:phút)?(?:\s*[-–]\s*\d{1,2}[h:]\d{2})?\s*,?\s*)?(?:thứ\s+\S+(?:\s+\S+)?\s*,?\s*)?(?:ngày\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4})/i
  );
  if (!fullMatch) {
    return { hasDeadline: false, displayText: 'Không có hạn chót cụ thể' };
  }
  const hour = fullMatch[1] ? Number(fullMatch[1]) : 17;
  const minute = fullMatch[2] ? Number(fullMatch[2]) : 0;
  const day = Number(fullMatch[3]);
  const month = Number(fullMatch[4]);
  const year = Number(fullMatch[5]);

  const pad = (n: number) => String(n).padStart(2, '0');
  const isoDate = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+07:00`;
  const displayText = `${pad(hour)}:${pad(minute)} ngày ${pad(day)}/${pad(month)}/${year}`;

  const diffHours = (new Date(isoDate).getTime() - Date.now()) / (1000 * 60 * 60);
  let urgencyNote = 'Còn thời gian chuẩn bị';
  if (diffHours < 0) urgencyNote = 'Đã quá hạn hoặc sát giờ!';
  else if (diffHours <= 72) urgencyNote = `Rất gấp (còn ~${Math.max(1, Math.round(diffHours / 24))} ngày)`;
  else if (diffHours <= 168) urgencyNote = `Trong tuần này (~${Math.round(diffHours / 24)} ngày nữa)`;

  return { hasDeadline: true, isoDate, displayText, urgencyNote };
}

function inferCategory(email: EmailMessage): EmailCategory {
  const combined = `${email.fromName} ${email.fromEmail} ${email.subject} ${email.body}`.toLowerCase();
  if (/(workshop|hội thảo|thư mời tham dự|sự kiện|clb |events@ftu)/i.test(combined)) return 'su_kien';
  if (/(học bổng|ctctsv|công tác chính trị|khuyến khích học tập)/i.test(combined)) return 'hoc_bong_ctct';
  if (/(đào tạo|tín chỉ|đăng ký học phần|mở lớp|qldt)/i.test(combined)) return 'dao_tao';
  if (/(tiểu luận|báo cáo|môn |turnitin|e-learning|giảng viên|khoa |bài tập|khóa luận)/i.test(combined)) {
    return 'hoc_thuat';
  }
  if (/(học phí|tài chính|kế toán|công nợ|biên lai|tckt)/i.test(combined)) return 'tai_chinh';
  return 'thong_tin';
}

function buildLocalAnalysisAndPlan(
  email: EmailMessage,
  strictPiiApproval: boolean,
  deepMode: boolean,
  profile?: FTUStudentProfile
): PlannedAnalysisResult {
  const bodyHints = detectBodyReferenceHints(email.body);
  const extractedAttachments = (email.attachments || []).filter(
    (a) => a.extractionStatus === 'extracted' && a.extractedText?.trim()
  );
  const allLinks = email.extractedLinks || [];
  const relevantLinks = allLinks.filter((l) => l.isRelevantToTask);

  const attachmentFullText = extractedAttachments.map((a) => a.extractedText || '').join('\n');
  const linkFetchedFullText = relevantLinks.map((l) => l.fetchedText || '').join('\n');

  const combined = `${email.subject}\n${email.body}${
    deepMode ? `\n${attachmentFullText}\n${linkFetchedFullText}` : ''
  }`;
  const lower = combined.toLowerCase();

  const isNewsletter =
    extractedAttachments.length === 0 &&
    relevantLinks.length === 0 &&
    /(bản tin tự động|không cần phản hồi|điểm tin nổi bật|newsletter|no-reply.*digest)/i.test(lower);

  const category = inferCategory(email);
  const bodyDeadline = parseVietnameseDeadline(`${email.subject}\n${email.body}`);
  const effectiveDeadline = bodyDeadline.hasDeadline
    ? bodyDeadline
    : parseVietnameseDeadline(`${attachmentFullText}\n${linkFetchedFullText}`);

  const attachmentInsights: AttachmentInsight[] =
    deepMode && profile
      ? (email.attachments || []).map((att) => analyzeAttachmentLocally(att, profile))
      : [];

  const piiSet = new Set<PersonalDataField>(
    category === 'su_kien' && /không yêu cầu nộp hồ sơ/i.test(lower)
      ? []
      : detectPersonalDataInText(combined)
  );
  attachmentInsights.forEach((ins) => ins.piiFieldsFound.forEach((f) => piiSet.add(f)));
  // Forms almost always need student identification
  if (relevantLinks.some((l) => l.type === 'google_form')) {
    piiSet.add('fullName');
    piiSet.add('studentId');
    piiSet.add('ftuEmail');
  }
  const piiFields = Array.from(piiSet);

  if (isNewsletter) {
    return {
      analysis: {
        hasActionableTask: false,
        category: 'thong_tin',
        priority: 'none',
        summary: 'Email bản tin cập nhật thông tin, không phát sinh đầu việc hay hạn chót cần thực hiện.',
        problemStatement: 'Không có công việc cần giải quyết.',
        deadline: { hasDeadline: false, displayText: 'Không có' },
        keyRequirements: ['Đọc tham khảo (không yêu cầu phản hồi).'],
        detectedPersonalDataFields: [],
        attachmentInsights: [],
        deepAnalyzed: deepMode,
        analyzedAt: new Date().toISOString(),
        engineUsed: 'local-engine',
      },
      subAgents: [],
    };
  }

  let priority: TaskPriority = 'medium';
  if (/(khẩn|gấp|urgent|loại khỏi danh sách|ảnh hưởng danh sách dự thi|chưa xác nhận)/i.test(lower)) {
    priority = 'urgent';
  } else if (
    effectiveDeadline.hasDeadline &&
    (category === 'hoc_bong_ctct' ||
      category === 'dao_tao' ||
      category === 'tai_chinh' ||
      category === 'hoc_thuat')
  ) {
    priority = 'high';
  } else if (category === 'su_kien') {
    priority = 'low';
  }

  // Stage 1: Tasks directly from email body
  const bodyExtractedTasks =
    bodyHints.bodyActionLines.length > 0
      ? bodyHints.bodyActionLines
      : [`Rà soát và xử lý yêu cầu chính trong email "${email.subject}".`];

  // Stage 2: Evidence from Files & Links
  const hasRelevantFiles = (email.attachments || []).length > 0;
  const hasRelevantLinks = relevantLinks.length > 0;
  const attExtraTasks: string[] = [];
  const constraintsAndRisks: string[] = [];

  for (const ins of attachmentInsights) {
    if (ins.matchedStudentNote) {
      attExtraTasks.push(`[Từ file ${ins.filename}] ${ins.matchedStudentNote}`);
    }
    for (const t of ins.extractedTasks.slice(0, 3)) {
      attExtraTasks.push(`[Từ file ${ins.filename}] ${t}`);
    }
    for (const dl of ins.deadlinesFound) {
      constraintsAndRisks.push(`Mốc phụ trong ${ins.filename}: ${dl}`);
    }
  }

  for (const link of relevantLinks) {
    attExtraTasks.push(`[Từ link ${link.typeLabel}] ${link.relevanceReason} (${link.url})`);
    if (link.fetchStatus === 'login_required') {
      constraintsAndRisks.push(`Đường link ${link.domain} yêu cầu đăng nhập tài khoản FTU/Google để thao tác.`);
    }
  }

  if (bodyHints.mentionsAttachment && !hasRelevantFiles) {
    constraintsAndRisks.push(
      'Nội dung email có nhắc tới file đính kèm nhưng chưa thấy tệp nào — hãy kiểm tra lại Gmail gốc hoặc bấm "+ Đính kèm file".'
    );
  }

  const keyRequirements = [...bodyExtractedTasks.slice(0, 5), ...attExtraTasks].slice(0, 10);

  // Stage 3: Synthesize "Cần làm gì" (whatToDo) & "Làm như thế nào" (howToDoSteps)
  const needsReplyEmail =
    /(gửi email|phản hồi|xác nhận qua email|reply|trả lời email|nộp đơn qua email)/i.test(lower);
  const needsFormOrPortal =
    relevantLinks.some((l) => l.type === 'google_form' || l.type === 'ftu_portal') ||
    /(điền form|google form|biểu mẫu|đăng ký trên cổng|e-learning|elearning)/i.test(lower);
  const needsDocumentDraft =
    category === 'hoc_thuat' ||
    /(viết báo cáo|tiểu luận|lập kế hoạch|mẫu đơn|đề cương|slide|thuyết trình)/i.test(lower);

  const howToDoSteps: DeepExecutionStep[] = [];
  const mkId = (suffix: string) => `${email.id}-agent-${suffix}${deepMode ? '-deep' : ''}`;
  const subAgents: SpawnedSubAgent[] = [];

  // Step 3.1 + Agent: Evidence Audit (ONLY if files or relevant links exist)
  if (deepMode && (extractedAttachments.length > 0 || relevantLinks.length > 0)) {
    const auditorName = 'Attachment & Link Auditor Agent';
    howToDoSteps.push({
      stepNumber: howToDoSteps.length + 1,
      title: 'Đối chiếu toàn bộ File đính kèm & Đường link liên quan',
      whatToDo: `Tổng hợp mọi quy định, biểu mẫu, danh sách và mốc thời gian từ ${extractedAttachments.length} tệp đính kèm và ${relevantLinks.length} đường link.`,
      howToDo:
        'Đọc các bảng/điều kiện đã bóc tách, kiểm tra xem tên/MSSV của bạn có nằm trong danh sách không, và mở các link yêu cầu đăng nhập nếu cần.',
      evidenceSources: [
        ...extractedAttachments.map((a) => `File: ${a.filename}`),
        ...relevantLinks.map((l) => `Link: ${l.typeLabel} (${l.domain})`),
      ],
      requiresPersonalData: false,
      assignedSubAgent: auditorName,
    });

    subAgents.push({
      id: mkId('evidence-auditor'),
      name: auditorName,
      roleType: 'verifier',
      roleLabel: `Rà soát ${extractedAttachments.length} File & ${relevantLinks.length} Link`,
      objective: `Đối chiếu chi tiết nội dung bóc tách từ tệp đính kèm và đường link liên quan để rút ra ràng buộc, điều kiện và mốc thời gian ẩn.`,
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // Step 3.2 + Agent: Core Playbook / Checklist Agent
  const playbookName = 'Execution Playbook Agent';
  howToDoSteps.push({
    stepNumber: howToDoSteps.length + 1,
    title: 'Lập checklist hành động & Kiểm tra điều kiện đáp ứng',
    whatToDo: `Hoàn thành ${keyRequirements.length} đầu việc cốt lõi từ nội dung email${
      extractedAttachments.length ? ' và tệp đính kèm' : ''
    }.`,
    howToDo:
      'Đi lần lượt từng đầu việc theo thứ tự ưu tiên, đánh dấu những mục đã đủ dữ kiện và các tài liệu còn thiếu trước hạn chót.',
    evidenceSources: [
      'Nội dung email',
      ...extractedAttachments.slice(0, 2).map((a) => `File: ${a.filename}`),
    ],
    deadline: effectiveDeadline.hasDeadline ? effectiveDeadline.displayText : undefined,
    requiresPersonalData: false,
    assignedSubAgent: playbookName,
  });

  subAgents.push({
    id: mkId('playbook'),
    name: playbookName,
    roleType: 'policy_researcher',
    roleLabel: 'Tổng hợp Làm gì & Làm như thế nào',
    objective: `Biên soạn hướng dẫn từng bước (What & How) dựa trên nội dung email, file đính kèm và đường link cho "${email.subject.slice(0, 55)}".`,
    status: 'queued',
    requiresApproval: false,
    sensitiveFields: [],
    logs: [],
  });

  // Step 3.3 + Agent: Deadline Scheduler (ONLY if deadline exists)
  if (effectiveDeadline.hasDeadline) {
    const calName = 'Deadline Scheduler Agent';
    howToDoSteps.push({
      stepNumber: howToDoSteps.length + 1,
      title: `Cố định lịch & Nhắc hạn (${effectiveDeadline.displayText})`,
      whatToDo: `Đảm bảo không bỏ lỡ hạn chót ${effectiveDeadline.displayText}.`,
      howToDo: 'Nhập tệp lịch .ICS (kèm nhắc trước 24h) vào Google Calendar / Outlook ngay lập tức.',
      evidenceSources: ['Mốc thời gian bóc tách từ Email/File'],
      deadline: effectiveDeadline.displayText,
      requiresPersonalData: false,
      assignedSubAgent: calName,
    });

    subAgents.push({
      id: mkId('calendar'),
      name: calName,
      roleType: 'calendar_scheduler',
      roleLabel: 'Tạo lịch nhắc Deadline (.ICS)',
      objective: `Tạo sự kiện lịch .ics cho mốc ${effectiveDeadline.displayText} kèm ghi chú đường link/file liên quan.`,
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // Step 3.4 + Agent: Document / Report Drafter (ONLY if document/academic task detected)
  if (needsDocumentDraft) {
    const docName = 'Document & Outline Agent';
    howToDoSteps.push({
      stepNumber: howToDoSteps.length + 1,
      title: 'Xây dựng đề cương / tài liệu đáp ứng đúng tiêu chí',
      whatToDo: 'Tạo khung tài liệu / báo cáo / mẫu đơn bám sát mọi yêu cầu từ email và tệp hướng dẫn.',
      howToDo:
        'Dùng khung đề cương do Sub-Agent tạo, điền nội dung chính, kiểm tra đúng định dạng/cú pháp đặt tên file trước khi nộp.',
      evidenceSources: [
        'Nội dung email',
        ...extractedAttachments.map((a) => `File: ${a.filename}`),
      ],
      deadline: effectiveDeadline.hasDeadline ? effectiveDeadline.displayText : undefined,
      requiresPersonalData: false,
      assignedSubAgent: docName,
    });

    subAgents.push({
      id: mkId('drafter'),
      name: docName,
      roleType: 'document_drafter',
      roleLabel: 'Soạn Đề cương / Tài liệu thực hiện',
      objective: `Lập kế hoạch & khung tài liệu chi tiết bám sát tiêu chí từ email và file đính kèm cho "${email.subject.slice(0, 50)}".`,
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // Step 3.5 + Agent: Form / Portal Preparation (ONLY if form/portal link detected)
  if (needsFormOrPortal) {
    const formAgentName = 'Form & Portal Data Agent';
    const targetLinks = relevantLinks
      .filter((l) => l.type === 'google_form' || l.type === 'ftu_portal')
      .map((l) => l.url);
    const usesPii = piiFields.length > 0;

    howToDoSteps.push({
      stepNumber: howToDoSteps.length + 1,
      title: 'Chuẩn bị dữ liệu điền Biểu mẫu / Thao tác trên Cổng FTU',
      whatToDo: `Hoàn tất điền biểu mẫu / nộp dữ liệu trực tuyến${targetLinks.length ? ` (${targetLinks[0]})` : ''}.`,
      howToDo:
        'Phê duyệt dữ liệu cá nhân cần dùng → Sub-Agent tổng hợp sẵn từng trường thông tin để bạn đối chiếu và điền nhanh, tránh sai sót.',
      evidenceSources: targetLinks.length ? targetLinks.map((u) => `Link: ${u}`) : ['Yêu cầu biểu mẫu trong Email'],
      deadline: effectiveDeadline.hasDeadline ? effectiveDeadline.displayText : undefined,
      requiresPersonalData: usesPii,
      assignedSubAgent: formAgentName,
    });

    subAgents.push({
      id: mkId('form-prep'),
      name: formAgentName,
      roleType: 'form_preparer',
      roleLabel: 'Chuẩn bị dữ liệu điền Form / Cổng FTU',
      objective: `Chuẩn bị gói thông tin từng trường cần điền vào biểu mẫu / cổng trực tuyến${
        targetLinks.length ? ` (${targetLinks[0]})` : ''
      }.`,
      status: 'queued',
      requiresApproval: strictPiiApproval && usesPii,
      sensitiveFields: usesPii ? piiFields : [],
      logs: [],
    });
  }

  // Step 3.6 + Agent: Email Composer (ONLY if email reply/submission is needed or PII email needed without form)
  if (needsReplyEmail || (piiFields.length > 0 && !needsFormOrPortal && category !== 'su_kien')) {
    const mailAgentName = 'FTU Email Composer Agent';
    howToDoSteps.push({
      stepNumber: howToDoSteps.length + 1,
      title: `Soạn & gửi Email phản hồi tới ${email.fromEmail}`,
      whatToDo: `Gửi email xác nhận / phản hồi đầy đủ thông tin yêu cầu về ${email.fromEmail}.`,
      howToDo:
        'Kiểm duyệt thông tin cá nhân tại Cổng HITL → nhận bản nháp chuẩn văn phong FTU → kiểm tra đính kèm cần thiết → mở trên Gmail hoặc lưu vào Gmail Drafts.',
      evidenceSources: ['Nội dung email', ...extractedAttachments.slice(0, 1).map((a) => `File: ${a.filename}`)],
      deadline: effectiveDeadline.hasDeadline ? effectiveDeadline.displayText : undefined,
      requiresPersonalData: piiFields.length > 0,
      assignedSubAgent: mailAgentName,
    });

    subAgents.push({
      id: mkId('email-composer'),
      name: mailAgentName,
      roleType: 'email_composer',
      roleLabel: 'Soạn Email phản hồi chuẩn FTU',
      objective: `Soạn email phản hồi gửi ${email.fromEmail} đáp ứng đủ các mục yêu cầu từ email & file đính kèm.`,
      status: 'queued',
      requiresApproval: strictPiiApproval && piiFields.length > 0,
      sensitiveFields: piiFields,
      logs: [],
    });
  }

  const fileAndLinkParts: string[] = [];
  if (hasRelevantFiles) {
    fileAndLinkParts.push(
      `Có ${email.attachments!.length} tệp đính kèm (đã bóc tách ${extractedAttachments.length} tệp: ${
        extractedAttachments.map((a) => a.filename).join(', ') || 'chưa có text'
      })`
    );
  } else if (bodyHints.mentionsAttachment) {
    fileAndLinkParts.push('Email nhắc tới tệp đính kèm nhưng chưa có tệp được nạp');
  } else {
    fileAndLinkParts.push('Không có tệp đính kèm');
  }

  if (hasRelevantLinks) {
    fileAndLinkParts.push(
      `phát hiện ${relevantLinks.length} đường link liên quan (${relevantLinks
        .map((l) => l.typeLabel)
        .join(', ')})`
    );
  } else {
    fileAndLinkParts.push('không có đường link tác vụ liên quan');
  }

  const deepPlan: DeepAnalysisPlan = {
    bodyExtractedTasks,
    hasRelevantFiles,
    hasRelevantLinks,
    fileAndLinkSummary: `${fileAndLinkParts.join('; ')}.`,
    whatToDoList: howToDoSteps.map((s) => s.whatToDo),
    howToDoSteps,
    constraintsAndRisks:
      constraintsAndRisks.length > 0
        ? constraintsAndRisks
        : ['Kiểm tra lại đúng hạn chót và đối chiếu thông tin cá nhân trước khi gửi/nộp chính thức.'],
    subAgentRationale: `Dựa trên phân tích "Làm gì & Làm như thế nào", hệ thống chỉ khởi tạo đúng ${subAgents.length} Sub-Agent cần thiết (${subAgents
      .map((s) => s.name)
      .join(', ')}) — tránh tạo agent thừa và khóa HITL cho các agent chạm dữ liệu cá nhân.`,
  };

  const categoryProblemMap: Record<EmailCategory, string> = {
    hoc_bong_ctct: `Rà soát yêu cầu từ ${email.fromName} liên quan đến học bổng / công tác sinh viên và hoàn thiện hồ sơ trước hạn chót.`,
    dao_tao: `Kiểm tra thông báo đào tạo / tín chỉ "${email.subject}" và thực hiện đúng mốc thời gian quy định.`,
    hoc_thuat: `Rà soát yêu cầu học thuật / bài nộp trong "${email.subject}" (kèm file & link đính kèm nếu có) và hoàn thành đúng hạn.`,
    tai_chinh: `Kiểm tra thông tin tài chính / học phí trong "${email.subject}" và phản hồi đối chiếu trước hạn chót.`,
    su_kien: `Xem xét lịch trình sự kiện "${email.subject}" và thêm lịch nhắc nhở vào Calendar nếu tham dự.`,
    thong_tin: `Tổng hợp yêu cầu từ email "${email.subject}" (và tệp/link liên quan) để triển khai các đầu việc cần thiết.`,
  };

  const dynamicSummary = `${email.fromName}: ${email.snippet.slice(0, 140)}${
    effectiveDeadline.hasDeadline ? ` — Hạn: ${effectiveDeadline.displayText}.` : '.'
  }${deepMode ? ` ${deepPlan.fileAndLinkSummary}` : ''}`;

  return {
    analysis: {
      hasActionableTask: true,
      category,
      priority,
      summary: dynamicSummary,
      problemStatement: categoryProblemMap[category],
      deadline: effectiveDeadline,
      keyRequirements,
      detectedPersonalDataFields: piiFields,
      attachmentInsights,
      deepPlan: deepMode ? deepPlan : undefined,
      deepAnalyzed: deepMode,
      analyzedAt: new Date().toISOString(),
      engineUsed: 'local-engine',
    },
    subAgents,
  };
}

export async function analyzeEmailAndPlanAgents(
  email: EmailMessage,
  settings: AppSettings,
  options?: { deepMode?: boolean; profile?: FTUStudentProfile }
): Promise<PlannedAnalysisResult> {
  const deepMode = Boolean(options?.deepMode);
  const profile = options?.profile;
  const attachmentSection = deepMode ? buildAttachmentsPromptSection(email) : '';
  const linksSection = deepMode ? buildLinksPromptSection(email.extractedLinks || []) : '';

  const prompt = `Bạn là Orchestrator của hệ thống Multi-Agent AI xử lý Email FTU.
Hãy thực hiện ĐÚNG QUY TRÌNH PHÂN TÍCH 4 BƯỚC sau và trả về DUY NHẤT một JSON hợp lệ:
- Bước 1: Bóc tách các công việc cần làm trực tiếp từ nội dung email.
- Bước 2: Dựa vào thông tin trong email, rà soát toàn bộ FILE ĐÍNH KÈM và ĐƯỜNG LINK xem cái nào liên quan đến công việc nào, rút ra dữ kiện/quy định/deadline ẩn.
- Bước 3: Phân tích thật kỹ "CẦN LÀM GÌ" (whatToDoList) và "LÀM NHƯ THẾ NÀO" (howToDoSteps — từng bước cụ thể, dẫn chứng rõ nguồn Email/File/Link, nêu rõ rủi ro/ràng buộc).
- Bước 4: Chỉ quyết định sinh ra ĐÚNG CÁC SUB-AGENT THỰC SỰ CẦN THIẾT cho các bước ở Bước 3 (không tạo agent thừa!).

EMAIL:
- Từ: ${email.fromName} <${email.fromEmail}>
- Tiêu đề: ${email.subject}
- Thời gian nhận: ${email.receivedAt}
- Nội dung:
${email.body}
${
  deepMode
    ? `\nNỘI DUNG CÁC TỆP ĐÍNH KÈM ĐÃ BÓC TÁCH:\n${attachmentSection}\n\nCÁC ĐƯỜNG LINK PHÁT HIỆN TRONG EMAIL / ĐÍNH KÈM:\n${linksSection}\n\nHỒ SƠ ĐỐI CHIẾU (chỉ để kiểm tra xem MSSV/Họ tên có trong danh sách đính kèm không): MSSV=${
        profile?.studentId || '(chưa nhập)'
      }, Họ tên=${profile?.fullName || '(chưa nhập)'}, Lớp=${profile?.className || '(chưa nhập)'}`
    : ''
}

JSON SCHEMA (trả về tiếng Việt rõ ràng, thực tế):
{
  "hasActionableTask": boolean,
  "category": "dao_tao" | "hoc_bong_ctct" | "hoc_thuat" | "tai_chinh" | "su_kien" | "thong_tin",
  "priority": "urgent" | "high" | "medium" | "low" | "none",
  "summary": "Tóm tắt 1-2 câu",
  "problemStatement": "Phân tích cốt lõi công việc cần giải quyết",
  "deadline": {
    "hasDeadline": boolean,
    "isoDate": "YYYY-MM-DDTHH:mm:00+07:00 hoặc null",
    "displayText": "VD: 17:00 ngày 25/12/2026 hoặc Không có",
    "urgencyNote": "Ghi chú mức độ gấp"
  },
  "keyRequirements": ["Yêu cầu 1", "Yêu cầu 2"],
  "detectedPersonalDataFields": ["fullName" | "studentId" | "ftuEmail" | "phone" | "citizenId" | "faculty" | "className" | "bankAccount" | "gpa" | "drlScore" | "externalEmailSend"],
  "attachmentInsights": [
    {
      "filename": "Tên file đính kèm",
      "summary": "Tóm tắt phát hiện quan trọng nhất trong file này",
      "extractedTasks": ["Đầu việc / quy định cụ thể trong file"],
      "deadlinesFound": ["Các mốc thời gian ẩn trong file"],
      "piiFieldsFound": ["studentId"],
      "matchedStudentNote": "Ghi rõ nếu thấy MSSV/tên sinh viên trong file, hoặc null"
    }
  ],
  "deepPlan": {
    "bodyExtractedTasks": ["Công việc sơ bộ bóc từ nội dung email"],
    "hasRelevantFiles": boolean,
    "hasRelevantLinks": boolean,
    "fileAndLinkSummary": "Đánh giá mối liên hệ giữa nội dung email với các file và đường link",
    "whatToDoList": ["Mục tiêu / đầu ra cụ thể 1", "Mục tiêu / đầu ra cụ thể 2"],
    "howToDoSteps": [
      {
        "stepNumber": 1,
        "title": "Tên bước ngắn gọn",
        "whatToDo": "Cần làm gì ở bước này",
        "howToDo": "Làm như thế nào thật cụ thể (công cụ, cú pháp, đường link, tệp cần dùng)",
        "evidenceSources": ["Nội dung email", "File: ... hoặc Link: ..."],
        "deadline": "Mốc thời gian của bước này (hoặc null)",
        "requiresPersonalData": boolean,
        "assignedSubAgent": "Tên Sub-Agent phụ trách bước này"
      }
    ],
    "constraintsAndRisks": ["Ràng buộc / lưu ý quan trọng / rủi ro trễ hạn hoặc sai cú pháp"],
    "subAgentRationale": "Giải thích tại sao chỉ sinh đúng các Sub-Agent dưới đây"
  },
  "subAgents": [
    {
      "name": "Tên Agent con ngắn gọn",
      "roleType": "verifier" | "policy_researcher" | "calendar_scheduler" | "document_drafter" | "email_composer" | "form_preparer",
      "roleLabel": "Vai trò bằng tiếng Việt",
      "objective": "Mục tiêu cụ thể gắn với bước trong howToDoSteps",
      "requiresApproval": boolean,
      "sensitiveFields": ["...các trường PII mà agent con này cần dùng, rỗng nếu không đụng dữ liệu cá nhân..."]
    }
  ]
}

Quy tắc bảo mật bắt buộc: Bất kỳ Sub-Agent nào dùng dữ liệu cá nhân (MSSV, CCCD, SĐT, STK, GPA...) hoặc soạn email/điền form ra ngoài phải có requiresApproval = true và liệt kê rõ sensitiveFields.`;

  let llmError: string | undefined;
  try {
    const llmRes = await runActiveLLM(settings, prompt, true);
    if (llmRes) {
      const parsed = extractJsonBlock(llmRes.text);
      const attachmentText = deepMode
        ? (email.attachments || []).map((a) => a.extractedText || '').join('\n')
        : '';
      const heuristicPii = detectPersonalDataInText(`${email.subject}\n${email.body}\n${attachmentText}`);
      const mergedPii = Array.from(
        new Set<PersonalDataField>([
          ...(Array.isArray(parsed.detectedPersonalDataFields) ? parsed.detectedPersonalDataFields : []),
          ...heuristicPii,
        ])
      );

      const rawInsights = Array.isArray(parsed.attachmentInsights) ? parsed.attachmentInsights : [];
      const mappedInsights: AttachmentInsight[] = rawInsights.map((ins: any, idx: number) => {
        const matchedAtt = (email.attachments || []).find((a) => a.filename === ins.filename);
        return {
          attachmentId: matchedAtt?.id || `llm-att-${idx}`,
          filename: ins.filename || matchedAtt?.filename || `Tệp #${idx + 1}`,
          summary: ins.summary || '',
          extractedTasks: Array.isArray(ins.extractedTasks) ? ins.extractedTasks : [],
          deadlinesFound: Array.isArray(ins.deadlinesFound) ? ins.deadlinesFound : [],
          piiFieldsFound: Array.isArray(ins.piiFieldsFound) ? ins.piiFieldsFound : [],
          matchedStudentNote: ins.matchedStudentNote || undefined,
        };
      });

      let deepPlan: DeepAnalysisPlan | undefined;
      if (deepMode && parsed.deepPlan && typeof parsed.deepPlan === 'object') {
        deepPlan = {
          bodyExtractedTasks: Array.isArray(parsed.deepPlan.bodyExtractedTasks)
            ? parsed.deepPlan.bodyExtractedTasks
            : [],
          hasRelevantFiles: Boolean(parsed.deepPlan.hasRelevantFiles),
          hasRelevantLinks: Boolean(parsed.deepPlan.hasRelevantLinks),
          fileAndLinkSummary: parsed.deepPlan.fileAndLinkSummary || '',
          whatToDoList: Array.isArray(parsed.deepPlan.whatToDoList) ? parsed.deepPlan.whatToDoList : [],
          howToDoSteps: Array.isArray(parsed.deepPlan.howToDoSteps)
            ? parsed.deepPlan.howToDoSteps.map((st: any, idx: number) => ({
                stepNumber: typeof st.stepNumber === 'number' ? st.stepNumber : idx + 1,
                title: st.title || `Bước ${idx + 1}`,
                whatToDo: st.whatToDo || '',
                howToDo: st.howToDo || '',
                evidenceSources: Array.isArray(st.evidenceSources) ? st.evidenceSources : ['Nội dung email'],
                deadline: st.deadline || undefined,
                requiresPersonalData: Boolean(st.requiresPersonalData),
                assignedSubAgent: st.assignedSubAgent || undefined,
              }))
            : [],
          constraintsAndRisks: Array.isArray(parsed.deepPlan.constraintsAndRisks)
            ? parsed.deepPlan.constraintsAndRisks
            : [],
          subAgentRationale: parsed.deepPlan.subAgentRationale || '',
        };
      }

      const subAgents: SpawnedSubAgent[] = (Array.isArray(parsed.subAgents) ? parsed.subAgents : []).map(
        (sa: any, idx: number) => {
          const saSensitive: PersonalDataField[] = Array.isArray(sa.sensitiveFields) ? sa.sensitiveFields : [];
          const needsApproval =
            settings.strictPiiApproval &&
            (Boolean(sa.requiresApproval) ||
              saSensitive.length > 0 ||
              sa.roleType === 'email_composer' ||
              sa.roleType === 'form_preparer');
          return {
            id: `${email.id}-llm-agent-${idx + 1}${deepMode ? '-deep' : ''}`,
            name: sa.name || `Sub-Agent #${idx + 1}`,
            roleType: (sa.roleType as SubAgentRoleType) || 'policy_researcher',
            roleLabel: sa.roleLabel || 'Xử lý tác vụ con',
            objective: sa.objective || 'Hoàn thành công việc được giao',
            status: 'queued',
            requiresApproval: needsApproval,
            sensitiveFields: saSensitive.length > 0 ? saSensitive : needsApproval ? mergedPii : [],
            logs: [],
          };
        }
      );

      return {
        analysis: {
          hasActionableTask: Boolean(parsed.hasActionableTask),
          category: parsed.category || inferCategory(email),
          priority: parsed.priority || 'medium',
          summary: parsed.summary || email.snippet,
          problemStatement: parsed.problemStatement || 'Cần xử lý yêu cầu trong email.',
          deadline: {
            hasDeadline: Boolean(parsed.deadline?.hasDeadline),
            isoDate: parsed.deadline?.isoDate || undefined,
            displayText: parsed.deadline?.displayText || 'Không có',
            urgencyNote: parsed.deadline?.urgencyNote || undefined,
          },
          keyRequirements: Array.isArray(parsed.keyRequirements) ? parsed.keyRequirements : [],
          detectedPersonalDataFields: mergedPii,
          attachmentInsights: mappedInsights,
          deepPlan,
          deepAnalyzed: deepMode,
          analyzedAt: new Date().toISOString(),
          engineUsed: llmRes.engine,
        },
        subAgents,
      };
    }
  } catch (err: any) {
    llmError = err?.message || 'Lỗi gọi AI API — đã chuyển tạm sang bộ máy phân tích cục bộ.';
    console.warn('LLM analysis failed, falling back to local engine:', err);
  }

  const localRes = buildLocalAnalysisAndPlan(email, settings.strictPiiApproval, deepMode, profile);
  return { ...localRes, llmError };
}

// ---------- Sub-Agent Execution (Generates Real Deliverables) ----------

function buildLocalSubAgentArtifact(
  email: EmailMessage,
  agent: SpawnedSubAgent,
  profile: FTUStudentProfile,
  approvedFields?: Record<string, string>
): SubAgentArtifact {
  const analysis = email.analysis;
  const fullName = approvedFields?.fullName || profile.fullName;
  const studentId = approvedFields?.studentId || profile.studentId;
  const className = approvedFields?.className || profile.className;
  const faculty = approvedFields?.faculty || profile.faculty;
  const phone = approvedFields?.phone || profile.phone;
  const citizenId = approvedFields?.citizenId || profile.citizenId;
  const bankAccount = approvedFields?.bankAccount || `${profile.bankName} - ${profile.bankAccount}`;
  const gpa = approvedFields?.gpa || profile.gpa;
  const drl = approvedFields?.drlScore || profile.drlScore;

  // 1. Attachment & Link Auditor Artifact
  if (agent.roleType === 'verifier') {
    const insights = analysis?.attachmentInsights || [];
    const links = (email.extractedLinks || []).filter((l) => l.isRelevantToTask);

    const fileBlocks = insights.map((ins, i) => {
      const matchLine = ins.matchedStudentNote
        ? `\n- **🎯 Đối chiếu hồ sơ của bạn:** ${ins.matchedStudentNote}`
        : '';
      const dlLines =
        ins.deadlinesFound.length > 0
          ? `\n- **⏰ Mốc thời gian ẩn trong tệp:**\n${ins.deadlinesFound.map((d) => `  - ${d}`).join('\n')}`
          : '';
      const taskLines =
        ins.extractedTasks.length > 0
          ? `\n- **📌 Yêu cầu/Quy định bóc tách được:**\n${ins.extractedTasks.map((t) => `  - [ ] ${t}`).join('\n')}`
          : '';
      return `### File ${i + 1}: \`${ins.filename}\`\n- **Tóm tắt:** ${ins.summary}${matchLine}${dlLines}${taskLines}`;
    });

    const linkBlocks = links.map(
      (l, i) =>
        `### Link ${i + 1}: [${l.typeLabel}] ${l.url}\n- **Liên quan:** ${l.relevanceReason}\n- **Ngữ cảnh email:** ${
          l.contextSnippet
        }${l.fetchedText ? `\n- **Nội dung trích xuất:** ${l.fetchedText.slice(0, 450)}` : ''}`
    );

    return {
      type: 'markdown',
      title: `Báo cáo Đối chiếu ${insights.length} File & ${links.length} Link liên quan`,
      content: `# Báo cáo Rà soát Tài liệu & Đường link Liên quan\n\n${
        [...fileBlocks, ...linkBlocks].join('\n\n') ||
        'Không có nội dung tệp đính kèm hoặc đường link bổ sung.'
      }`,
    };
  }

  // 2. Calendar Scheduler Artifact
  if (agent.roleType === 'calendar_scheduler') {
    const extraDeadlines = (analysis?.attachmentInsights || [])
      .flatMap((i) => i.deadlinesFound)
      .slice(0, 4)
      .join('\n- ');
    const relLinks = (email.extractedLinks || [])
      .filter((l) => l.isRelevantToTask)
      .map((l) => l.url)
      .slice(0, 3)
      .join('\n');

    const ics = generateIcsContent({
      title: email.subject,
      description: `${analysis?.problemStatement || email.snippet}\nNgười gửi: ${email.fromName} (${
        email.fromEmail
      })${extraDeadlines ? `\nCác mốc phụ từ file đính kèm:\n- ${extraDeadlines}` : ''}${
        relLinks ? `\nĐường link liên quan:\n${relLinks}` : ''
      }`,
      deadlineIso: analysis?.deadline.isoDate,
      location: 'Trường Đại học Ngoại thương (FTU)',
    });
    return {
      type: 'ics_calendar',
      title: `Lịch nhắc hạn: ${analysis?.deadline.displayText || 'Deadline FTU'}`,
      content: ics,
      metadata: {
        eventStartIso: analysis?.deadline.isoDate,
        eventLocation: 'Trường Đại học Ngoại thương (FTU)',
      },
    };
  }

  // 3. Document Drafter Artifact
  if (agent.roleType === 'document_drafter') {
    const reqList = (analysis?.keyRequirements || [])
      .map((r, i) => `${i + 1}. [ ] ${r}`)
      .join('\n');
    const attNotes = (analysis?.attachmentInsights || [])
      .flatMap((i) => i.extractedTasks.map((t) => `- (${i.filename}) ${t}`))
      .join('\n');

    return {
      type: 'markdown',
      title: `Kế hoạch & Đề cương thực hiện: ${email.subject.slice(0, 55)}`,
      content: `# Kế hoạch & Đề cương thực hiện: ${email.subject}

**Người gửi:** ${email.fromName} (\`${email.fromEmail}\`)
**Hạn chót:** ${analysis?.deadline.displayText || 'Không nêu rõ'}

## 1. Mục tiêu & Yêu cầu cốt lõi
${analysis?.problemStatement || email.snippet}

## 2. Danh sách yêu cầu bóc tách từ Email & Tệp đính kèm
${reqList || '1. [ ] Rà soát kỹ nội dung email và hoàn thành đúng tiến độ.'}
${attNotes ? `\n## 3. Quy định chi tiết từ tệp đính kèm\n${attNotes}\n` : ''}
## 4. Các bước triển khai đề xuất
- [ ] Chuẩn bị khung nội dung / tài liệu bám sát toàn bộ yêu cầu trên.
- [ ] Kiểm tra lại định dạng, quy tắc đặt tên tệp và mốc thời gian nộp bài.
- [ ] Nộp bài / gửi email xác nhận trước hạn chót **${analysis?.deadline.displayText || 'quy định'}**.`,
    };
  }

  // 4. Form / Portal Data Preparation Artifact
  if (agent.roleType === 'form_preparer') {
    const targetLinks = (email.extractedLinks || [])
      .filter((l) => l.isRelevantToTask)
      .map((l) => `- [${l.typeLabel}] ${l.url}`)
      .join('\n');

    const fieldsLines: string[] = [
      `- **Họ và tên:** ${fullName || '[Chưa nhập]'}`,
      `- **MSSV:** ${studentId || '[Chưa nhập]'}`,
      `- **Email FTU:** ${approvedFields?.ftuEmail || profile.ftuEmail || '[Chưa nhập]'}`,
      `- **Khoa / Viện:** ${faculty || '[Chưa nhập]'}`,
      `- **Lớp hành chính:** ${className || '[Chưa nhập]'}`,
    ];
    if (phone) fieldsLines.push(`- **Số điện thoại:** ${phone}`);
    if (citizenId) fieldsLines.push(`- **Số CCCD:** ${citizenId}`);
    if (gpa) fieldsLines.push(`- **GPA:** ${gpa}`);
    if (drl) fieldsLines.push(`- **Điểm rèn luyện:** ${drl}`);
    if (bankAccount.replace('-', '').trim()) fieldsLines.push(`- **Tài khoản ngân hàng:** ${bankAccount}`);

    return {
      type: 'form_payload',
      title: `Gói dữ liệu điền Biểu mẫu / Cổng FTU (Đã phê duyệt PII)`,
      content: `### Đường link cần mở để điền / nộp
${targetLinks || '- Mở cổng thông tin / biểu mẫu được nhắc trong email.'}

### Dữ liệu chuẩn hóa sẵn sàng copy-paste (đã qua kiểm duyệt HITL)
${fieldsLines.join('\n')}

### Lưu ý trước khi bấm Submit
${(analysis?.deepPlan?.constraintsAndRisks || ['Kiểm tra kỹ từng trường dữ liệu trước khi gửi.'])
  .map((c) => `- ${c}`)
  .join('\n')}`,
    };
  }

  // 5. Email Composer Artifact
  if (agent.roleType === 'email_composer') {
    const draftSubject = `Re: ${email.subject}`;
    const displayName = fullName || '[Họ và tên]';
    const displayMssv = studentId || '[MSSV]';
    const displayFaculty = faculty || '[Khoa/Viện]';
    const displayClass = className || '[Lớp hành chính]';

    const piiBlockLines: string[] = [
      `- Họ và tên: ${displayName}`,
      `- Mã số sinh viên (MSSV): ${displayMssv}`,
      `- Khoa / Viện: ${displayFaculty}`,
      `- Lớp hành chính: ${displayClass}`,
    ];
    if (agent.sensitiveFields.includes('phone') && phone) piiBlockLines.push(`- Số điện thoại liên hệ: ${phone}`);
    if (agent.sensitiveFields.includes('citizenId') && citizenId) piiBlockLines.push(`- Số CCCD: ${citizenId}`);
    if (agent.sensitiveFields.includes('gpa') && gpa) piiBlockLines.push(`- GPA: ${gpa}`);
    if (agent.sensitiveFields.includes('drlScore') && drl) piiBlockLines.push(`- Điểm rèn luyện: ${drl}`);
    if (agent.sensitiveFields.includes('bankAccount') && bankAccount.replace('-', '').trim()) {
      piiBlockLines.push(`- Tài khoản ngân hàng: ${bankAccount}`);
    }

    const body = `Kính gửi ${email.fromName},

Em là ${displayName}, sinh viên lớp ${displayClass} (${displayFaculty}), Trường Đại học Ngoại thương.

Căn cứ theo nội dung email "${email.subject}", em xin gửi email này để phản hồi và cung cấp các thông tin theo yêu cầu như sau:

${piiBlockLines.join('\n')}

Kính mong Quý Phòng/Thầy Cô xem xét và xác nhận giúp em.

Em xin trân trọng cảm ơn!

Trân trọng,
${displayName}${studentId ? `\nMSSV: ${studentId}` : ''}${phone ? ` | SĐT: ${phone}` : ''}`;

    return {
      type: 'email_draft',
      title: `Bản nháp Email chuẩn FTU gửi ${email.fromEmail}`,
      content: body,
      metadata: {
        to: email.fromEmail,
        subject: draftSubject,
      },
    };
  }

  // 6. Default: Execution Playbook / Checklist Agent
  const plan = analysis?.deepPlan;
  if (plan && plan.howToDoSteps.length > 0) {
    const stepsMd = plan.howToDoSteps
      .map(
        (s) =>
          `### Bước ${s.stepNumber}: ${s.title}\n- **Cần làm gì:** ${s.whatToDo}\n- **Làm như thế nào:** ${
            s.howToDo
          }\n- **Căn cứ:** ${s.evidenceSources.join(' | ')}${
            s.deadline ? `\n- **Hạn chót:** ${s.deadline}` : ''
          }${s.assignedSubAgent ? `\n- **Sub-Agent phụ trách:** \`${s.assignedSubAgent}\`` : ''}`
      )
      .join('\n\n');

    return {
      type: 'checklist',
      title: `Hướng dẫn Thực thi Chi tiết (Cần làm gì & Làm như thế nào)`,
      content: `## Đánh giá File đính kèm & Đường link\n${plan.fileAndLinkSummary}\n\n## Lộ trình thực hiện từng bước\n${stepsMd}\n\n## Lưu ý & Rủi ro cần tránh\n${plan.constraintsAndRisks
        .map((c) => `- ${c}`)
        .join('\n')}`,
    };
  }

  const reqBullets = (analysis?.keyRequirements || []).map((r, i) => `${i + 1}. [ ] ${r}`).join('\n');
  return {
    type: 'checklist',
    title: `Báo cáo phân tích & Checklist hành động`,
    content: `### Phân tích bài toán
${analysis?.problemStatement || email.snippet}

### Mốc thời gian quan trọng
- **Deadline chính:** ${analysis?.deadline.displayText || 'Không nêu rõ'} ${
      analysis?.deadline.urgencyNote ? `(${analysis.deadline.urgencyNote})` : ''
    }
- **Đơn vị gửi:** ${email.fromName} (\`${email.fromEmail}\`)

### Danh sách đầu việc cần hoàn thành
${reqBullets || '1. [ ] Kiểm tra kỹ nội dung email gốc và phản hồi đúng hạn.'}`,
  };
}

export async function executeSubAgentTask(params: {
  email: EmailMessage;
  agent: SpawnedSubAgent;
  profile: FTUStudentProfile;
  settings: AppSettings;
  approvedFields?: Record<string, string>;
  priorArtifacts?: Array<{ agentName: string; title: string; content: string }>;
  userInstruction?: string;
}): Promise<{ artifact: SubAgentArtifact; llmError?: string }> {
  const { email, agent, profile, settings, approvedFields, priorArtifacts = [], userInstruction } = params;

  if (agent.roleType === 'calendar_scheduler' && !userInstruction) {
    return { artifact: buildLocalSubAgentArtifact(email, agent, profile, approvedFields) };
  }

  const approvedDataSummary = approvedFields
    ? Object.entries(approvedFields)
        .filter(([, v]) => Boolean(v?.trim()))
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n') || 'Người dùng đã phê duyệt nhưng không cung cấp thêm trường cá nhân nào.'
    : 'KHÔNG được phép sử dụng dữ liệu cá nhân nhạy cảm trong task này.';

  const attachmentContext = buildAttachmentsPromptSection(email);
  const linksContext = buildLinksPromptSection(email.extractedLinks || []);
  const priorContext =
    priorArtifacts.length > 0
      ? priorArtifacts
          .map((p) => `[Kết quả từ ${p.agentName} — ${p.title}]\n${p.content.slice(0, 1400)}`)
          .join('\n\n')
      : 'Chưa có kết quả từ Sub-Agent trước.';

  const prompt = `Bạn là Sub-Agent chuyên trách "${agent.name}" (${agent.roleLabel}) trong hệ thống FTU Email Multi-Agent.
Mục tiêu cụ thể của bạn: ${agent.objective}
${userInstruction ? `\nYÊU CẦU CHỈNH SỬA / DẶN DÒ TRỰC TIẾP TỪ NGƯỜI DÙNG (BẮT BUỘC TUÂN THỦ): ${userInstruction}\n` : ''}
Thông tin Email gốc:
- Từ: ${email.fromName} <${email.fromEmail}>
- Tiêu đề: ${email.subject}
- Nội dung:
${email.body}

Nội dung các tệp đính kèm đã bóc tách:
${attachmentContext}

Các đường link liên quan trong email / tệp:
${linksContext}

Kế hoạch Làm gì & Làm như thế nào của Orchestrator:
${email.analysis?.deepPlan ? JSON.stringify(email.analysis.deepPlan, null, 2).slice(0, 2500) : 'Chưa có'}

Dữ liệu bàn giao từ các Sub-Agent chạy trước (Multi-Agent Handoff):
${priorContext}

Dữ liệu cá nhân ĐÃ ĐƯỢC NGƯỜI DÙNG PHÊ DUYỆT sử dụng (chỉ dùng đúng các giá trị này, tuyệt đối không bịa thêm số liệu giả):
${approvedDataSummary}

Tiêu chuẩn chất lượng bắt buộc:
- Tuyệt đối không viết chung chung hay dùng văn mẫu rỗng. Trích dẫn đúng tên tệp, mã môn, mốc giờ, đường link, yêu cầu cụ thể từ email/tệp đính kèm.
- Nếu là email draft: viết hoàn chỉnh, lịch sự chuẩn văn phong đại học, sẵn sàng gửi ngay (không kèm lời giải thích thừa bên ngoài).
- Nếu là kế hoạch / đề cương / gói dữ liệu điền form / báo cáo rà soát: trình bày Markdown rõ ràng, phân mục hành động cụ thể.`;

  let llmError: string | undefined;
  try {
    const llmRes = await runActiveLLM(settings, prompt, false);
    if (llmRes && llmRes.text.trim()) {
      if (agent.roleType === 'email_composer') {
        const fallback = buildLocalSubAgentArtifact(email, agent, profile, approvedFields);
        return {
          artifact: {
            type: 'email_draft',
            title: `Bản nháp AI (${llmRes.engine.toUpperCase()}) gửi ${email.fromEmail}`,
            content: llmRes.text.trim(),
            metadata: fallback.metadata,
          },
        };
      }
      return {
        artifact: {
          type:
            agent.roleType === 'policy_researcher'
              ? 'checklist'
              : agent.roleType === 'form_preparer'
              ? 'form_payload'
              : 'markdown',
          title: `${agent.roleLabel} (AI ${llmRes.engine.toUpperCase()})`,
          content: llmRes.text.trim(),
        },
      };
    }
  } catch (err: any) {
    llmError = err?.message || 'Lỗi gọi AI khi chạy Sub-Agent.';
    console.warn('Sub-agent LLM execution failed, using local artifact generator:', err);
  }

  const localArtifact = buildLocalSubAgentArtifact(email, agent, profile, approvedFields);
  if (userInstruction) {
    localArtifact.content = `${localArtifact.content}\n\n---\n**Ghi chú yêu cầu chỉnh sửa từ người dùng:** ${userInstruction}\n*(Gợi ý: Cấu hình Gemini API Key hoặc OpenAI API Key trong Cài đặt & Kết nối để Sub-Agent viết lại nội dung hoàn toàn bằng AI theo yêu cầu này.)*`;
  }
  return { artifact: localArtifact, llmError };
}
