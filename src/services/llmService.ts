import type {
  AppSettings,
  AttachmentInsight,
  EmailAnalysis,
  EmailCategory,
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

export interface PlannedAnalysisResult {
  analysis: EmailAnalysis;
  subAgents: SpawnedSubAgent[];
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
    generationConfig: {
      temperature: 0.2,
    },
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
          'Bạn là Hệ thống Multi-Agent AI chuyên phân tích email & tài liệu đính kèm Trường Đại học Ngoại thương (FTU). Trả lời chính xác bằng tiếng Việt.',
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
  if (extracted.length === 0) return 'Không có nội dung tệp đính kèm được bóc tách.';

  let budget = 11000;
  const parts: string[] = [];
  for (const att of extracted) {
    const chunk = (att.extractedText || '').slice(0, Math.min(4500, budget));
    budget -= chunk.length;
    parts.push(`[TỆP ĐÍNH KÈM: ${att.filename}]\n${chunk}`);
    if (budget <= 500) break;
  }
  return parts.join('\n\n');
}

// ---------- Local Vietnamese NLP / Heuristic Orchestration Engine ----------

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
  if (/(tiểu luận|báo cáo|môn |turnitin|e-learning|giảng viên|khoa )/i.test(combined)) return 'hoc_thuat';
  if (/(học phí|tài chính|kế toán|công nợ|biên lai|tckt)/i.test(combined)) return 'tai_chinh';
  return 'thong_tin';
}

function buildLocalAnalysisAndPlan(
  email: EmailMessage,
  strictPiiApproval: boolean,
  deepMode: boolean,
  profile?: FTUStudentProfile
): PlannedAnalysisResult {
  const extractedAttachments = (email.attachments || []).filter(
    (a) => a.extractionStatus === 'extracted' && a.extractedText?.trim()
  );
  const attachmentFullText = extractedAttachments.map((a) => a.extractedText || '').join('\n');
  const combined = `${email.subject}\n${email.body}${deepMode && attachmentFullText ? `\n${attachmentFullText}` : ''}`;
  const lower = combined.toLowerCase();
  const isNewsletter =
    extractedAttachments.length === 0 &&
    /(bản tin tự động|không cần phản hồi|điểm tin nổi bật|newsletter)/i.test(lower);

  const category = inferCategory(email);
  const deadline = parseVietnameseDeadline(`${email.subject}\n${email.body}`);
  const effectiveDeadline = deadline.hasDeadline ? deadline : parseVietnameseDeadline(attachmentFullText);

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
  const piiFields = Array.from(piiSet);

  if (isNewsletter) {
    return {
      analysis: {
        hasActionableTask: false,
        category: 'thong_tin',
        priority: 'none',
        summary:
          'Email bản tin cập nhật thông tin chung của FTU, không phát sinh đầu việc hay hạn chót cần thực hiện.',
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
  if (/(khẩn|loại khỏi danh sách|ảnh hưởng danh sách dự thi|chưa xác nhận stk)/i.test(lower)) {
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

  // Extract bullet requirements from email body
  const requirementLines = email.body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^(\d+\.|[-•*])\s+/.test(l))
    .map((l) => l.replace(/^(\d+\.|[-•*])\s+/, ''))
    .slice(0, 5);

  // Merge extra detailed tasks discovered inside attachments!
  const attExtraTasks: string[] = [];
  for (const ins of attachmentInsights) {
    if (ins.matchedStudentNote) {
      attExtraTasks.push(`[Từ ${ins.filename}] ${ins.matchedStudentNote}`);
    }
    for (const t of ins.extractedTasks.slice(0, 3)) {
      attExtraTasks.push(`[Từ ${ins.filename}] ${t}`);
    }
  }

  const keyRequirements = [...requirementLines, ...attExtraTasks].slice(0, 9);
  if (keyRequirements.length === 0) {
    keyRequirements.push('Rà soát nội dung email và hoàn thành đúng thời hạn yêu cầu.');
  }

  const categoryProblemMap: Record<EmailCategory, string> = {
    hoc_bong_ctct: `Rà soát yêu cầu từ ${email.fromName} liên quan đến học bổng / công tác sinh viên và hoàn thiện hồ sơ trước hạn chót.`,
    dao_tao: `Kiểm tra thông báo đào tạo / tín chỉ "${email.subject}" và thực hiện đúng mốc thời gian quy định.`,
    hoc_thuat: `Rà soát yêu cầu học thuật / bài nộp trong "${email.subject}" (kèm file đính kèm nếu có) và hoàn thành đúng hạn.`,
    tai_chinh: `Kiểm tra thông tin tài chính / học phí trong "${email.subject}" và phản hồi đối chiếu trước hạn chót.`,
    su_kien: `Xem xét lịch trình sự kiện "${email.subject}" và thêm lịch nhắc nhở vào Calendar nếu tham dự.`,
    thong_tin: `Tổng hợp yêu cầu từ email "${email.subject}" (và tệp đính kèm nếu có) để triển khai các đầu việc cần thiết.`,
  };

  const extraDeepSummary =
    deepMode && extractedAttachments.length > 0
      ? ` Đã rà soát chuyên sâu ${extractedAttachments.length} tệp đính kèm (${extractedAttachments
          .map((a) => a.filename)
          .join(', ')}).`
      : '';

  const dynamicSummary = `${email.fromName}: ${email.snippet.slice(0, 140)}${
    effectiveDeadline.hasDeadline ? ` — Hạn: ${effectiveDeadline.displayText}.` : '.'
  }${extraDeepSummary}`;

  const summaryMap: Record<EmailCategory, string> = {
    hoc_bong_ctct: dynamicSummary,
    dao_tao: dynamicSummary,
    hoc_thuat: dynamicSummary,
    tai_chinh: dynamicSummary,
    su_kien: dynamicSummary,
    thong_tin: dynamicSummary,
  };

  // Dynamically spawn specialized sub-agents
  const subAgents: SpawnedSubAgent[] = [];
  const mkId = (suffix: string) => `${email.id}-agent-${suffix}${deepMode ? '-deep' : ''}`;

  // 0. Dedicated Attachment Deep-Auditor Agent when attachments were extracted!
  if (deepMode && extractedAttachments.length > 0) {
    subAgents.push({
      id: mkId('att-auditor'),
      name: 'Attachment Deep-Auditor Agent',
      roleType: 'verifier',
      roleLabel: `Bóc tách & Đối chiếu ${extractedAttachments.length} File đính kèm`,
      objective: `Đọc kỹ từng tệp (${extractedAttachments
        .map((a) => a.filename)
        .join(', ')}), trích xuất mốc thời gian ẩn, quy tắc đặt tên file, tiêu chí chấm điểm và đối chiếu MSSV.`,
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // 1. Policy / Checklist Research Sub-Agent
  subAgents.push({
    id: mkId('research'),
    name: 'Policy & Checklist Agent',
    roleType: 'policy_researcher',
    roleLabel: deepMode ? 'Checklist chi tiết (Email + Đính kèm)' : 'Phân tích yêu cầu & Checklist',
    objective: `Bóc tách toàn bộ điều kiện, quy định và tạo danh sách kiểm tra chi tiết cho "${email.subject.slice(0, 55)}..."`,
    status: 'queued',
    requiresApproval: false,
    sensitiveFields: [],
    logs: [],
  });

  // 2. Calendar & Deadline Sub-Agent
  if (effectiveDeadline.hasDeadline) {
    subAgents.push({
      id: mkId('calendar'),
      name: 'Deadline Scheduler Agent',
      roleType: 'calendar_scheduler',
      roleLabel: 'Lập lịch & Tạo file .ICS',
      objective: `Tạo sự kiện nhắc nhở tự động trước 24h cho mốc ${effectiveDeadline.displayText} (xuất file .ics).`,
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // 3. Domain-specific Academic Outline Agent
  if (category === 'hoc_thuat') {
    subAgents.push({
      id: mkId('outline'),
      name: 'Academic Outline Agent',
      roleType: 'document_drafter',
      roleLabel: 'Lập dàn ý & Rubric chuẩn FTU',
      objective:
        'Xây dựng đề cương chi tiết bài tiểu luận bám sát cơ cấu điểm Rubric đính kèm (APA 7th, Turnitin < 20%, đúng cú pháp đặt tên file).',
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // 4. Sensitive PII / Form / Email Composer Sub-Agent (REQUIRES HUMAN APPROVAL!)
  if (piiFields.length > 0 && category !== 'su_kien') {
    const isFormHeavy = category === 'hoc_bong_ctct' || category === 'tai_chinh';
    subAgents.push({
      id: mkId('pii-composer'),
      name: isFormHeavy ? 'Personal Data & FTU Email Agent' : 'FTU Email Composer Agent',
      roleType: isFormHeavy ? 'form_preparer' : 'email_composer',
      roleLabel: isFormHeavy ? 'Chuẩn bị hồ sơ cá nhân & Soạn mail' : 'Soạn Email phản hồi chuẩn FTU',
      objective: isFormHeavy
        ? `Điền thông tin cá nhân (${piiFields.length} trường nhạy cảm) vào mẫu xác nhận theo đúng hướng dẫn file đính kèm và soạn email gửi ${email.fromEmail}.`
        : `Soạn email phản hồi/nộp bài gửi ${email.fromEmail} có kèm thông tin định danh sinh viên.`,
      status: 'queued',
      requiresApproval: strictPiiApproval,
      sensitiveFields: piiFields,
      dependsOn: [mkId('research')],
      logs: [],
    });
  }

  return {
    analysis: {
      hasActionableTask: true,
      category,
      priority,
      summary: summaryMap[category],
      problemStatement: categoryProblemMap[category],
      deadline: effectiveDeadline,
      keyRequirements,
      detectedPersonalDataFields: piiFields,
      attachmentInsights,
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

  const prompt = `Phân tích ${
    deepMode ? 'CHUYÊN SÂU (bao gồm toàn bộ nội dung FILE ĐÍNH KÈM)' : ''
  } email FTU sau và trả về DUY NHẤT một JSON hợp lệ theo schema dưới đây.

EMAIL:
- Từ: ${email.fromName} <${email.fromEmail}>
- Tiêu đề: ${email.subject}
- Thời gian nhận: ${email.receivedAt}
- Nội dung:
${email.body}
${
  deepMode
    ? `\nNỘI DUNG CÁC TỆP ĐÍNH KÈM ĐÃ BÓC TÁCH:\n${attachmentSection}\n\nTHÔNG TIN ĐỐI CHIẾU SINH VIÊN HIỆN TẠI (chỉ dùng để kiểm tra xem có tên/MSSV trong danh sách đính kèm hay không): MSSV=${
        profile?.studentId || ''
      }, Họ tên=${profile?.fullName || ''}, Khóa/Lớp=${profile?.className || ''}`
    : ''
}

JSON SCHEMA (trả về tiếng Việt tự nhiên):
{
  "hasActionableTask": boolean,
  "category": "dao_tao" | "hoc_bong_ctct" | "hoc_thuat" | "tai_chinh" | "su_kien" | "thong_tin",
  "priority": "urgent" | "high" | "medium" | "low" | "none",
  "summary": "Tóm tắt ngắn gọn 1-2 câu (nêu rõ thông tin quan trọng từ file đính kèm nếu có)",
  "problemStatement": "Phân tích rõ công việc cốt lõi cần giải quyết là gì",
  "deadline": {
    "hasDeadline": boolean,
    "isoDate": "YYYY-MM-DDTHH:mm:00+07:00 hoặc null",
    "displayText": "VD: 17:00 ngày 25/12/2026 hoặc Không có",
    "urgencyNote": "Ghi chú mức độ gấp"
  },
  "keyRequirements": ["Yêu cầu 1 (kèm chi tiết từ file đính kèm nếu có)", "Yêu cầu 2"],
  "detectedPersonalDataFields": ["fullName" | "studentId" | "ftuEmail" | "phone" | "citizenId" | "faculty" | "className" | "bankAccount" | "gpa" | "drlScore" | "externalEmailSend"],
  "attachmentInsights": [
    {
      "filename": "Tên file đính kèm",
      "summary": "Tóm tắt phát hiện quan trọng nhất trong file này",
      "extractedTasks": ["Đầu việc / quy định cụ thể chỉ có trong file này"],
      "deadlinesFound": ["Các mốc thời gian / deadline ẩn tìm thấy trong file"],
      "piiFieldsFound": ["studentId", "bankAccount"],
      "matchedStudentNote": "Ghi rõ nếu tìm thấy MSSV/tên/khóa của sinh viên trong file (hoặc null)"
    }
  ],
  "subAgents": [
    {
      "name": "Tên Agent con ngắn gọn",
      "roleType": "verifier" | "policy_researcher" | "calendar_scheduler" | "document_drafter" | "email_composer" | "form_preparer",
      "roleLabel": "Vai trò bằng tiếng Việt",
      "objective": "Mục tiêu cụ thể của task con này (bám sát nội dung file đính kèm nếu có)",
      "requiresApproval": boolean,
      "sensitiveFields": ["...các trường PII mà agent con này cần dùng, rỗng nếu không đụng dữ liệu cá nhân..."]
    }
  ]
}

Lưu ý bảo mật: Bất kỳ Agent con nào cần dùng dữ liệu cá nhân (MSSV, CCCD, SĐT, STK ngân hàng, GPA) hoặc soạn/gửi email ra ngoài bắt buộc đặt requiresApproval = true và liệt kê rõ sensitiveFields.`;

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
          deepAnalyzed: deepMode,
          analyzedAt: new Date().toISOString(),
          engineUsed: llmRes.engine,
        },
        subAgents,
      };
    }
  } catch (err) {
    console.warn('LLM analysis failed, falling back to local engine:', err);
  }

  return buildLocalAnalysisAndPlan(email, settings.strictPiiApproval, deepMode, profile);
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

  // Attachment Deep-Auditor Artifact
  if (agent.roleType === 'verifier') {
    const insights = analysis?.attachmentInsights || [];
    const blocks = insights.map((ins, i) => {
      const matchLine = ins.matchedStudentNote ? `\n- **🎯 Đối chiếu hồ sơ của bạn:** ${ins.matchedStudentNote}` : '';
      const dlLines =
        ins.deadlinesFound.length > 0
          ? `\n- **⏰ Mốc thời gian ẩn trong tệp:**\n${ins.deadlinesFound.map((d) => `  - ${d}`).join('\n')}`
          : '';
      const taskLines =
        ins.extractedTasks.length > 0
          ? `\n- **📌 Yêu cầu/Quy định bóc tách được:**\n${ins.extractedTasks.map((t) => `  - [ ] ${t}`).join('\n')}`
          : '';
      return `### ${i + 1}. Tệp \`${ins.filename}\`\n- **Tóm tắt:** ${ins.summary}${matchLine}${dlLines}${taskLines}`;
    });

    return {
      type: 'markdown',
      title: `Báo cáo Bóc tách Chuyên sâu ${insights.length} Tệp đính kèm`,
      content: `# Báo cáo Rà soát Nội dung Tệp đính kèm\n\n${
        blocks.join('\n\n') || 'Không phát hiện nội dung văn bản bổ sung trong tệp đính kèm.'
      }`,
    };
  }

  if (agent.roleType === 'calendar_scheduler') {
    const extraDeadlines = (analysis?.attachmentInsights || [])
      .flatMap((i) => i.deadlinesFound)
      .slice(0, 4)
      .join('\n- ');
    const ics = generateIcsContent({
      title: email.subject,
      description: `${analysis?.problemStatement || email.snippet}\nNgười gửi: ${email.fromName} (${
        email.fromEmail
      })${extraDeadlines ? `\nCác mốc phụ từ file đính kèm:\n- ${extraDeadlines}` : ''}`,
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

  if (agent.roleType === 'email_composer' || agent.roleType === 'form_preparer') {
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

  // Default: policy_researcher checklist
  const reqBullets = (analysis?.keyRequirements || [])
    .map((r, i) => `${i + 1}. [ ] ${r}`)
    .join('\n');

  return {
    type: 'checklist',
    title: analysis?.deepAnalyzed
      ? `Checklist Chuyên sâu (Đã hợp nhất Email + Đính kèm)`
      : `Báo cáo phân tích & Checklist hành động`,
    content: `### Phân tích bài toán
${analysis?.problemStatement || email.snippet}

### Mốc thời gian quan trọng
- **Deadline chính:** ${analysis?.deadline.displayText || 'Không nêu rõ'} ${
      analysis?.deadline.urgencyNote ? `(${analysis.deadline.urgencyNote})` : ''
    }
- **Đơn vị gửi:** ${email.fromName} (\`${email.fromEmail}\`)

### Danh sách đầu việc cần hoàn thành
${reqBullets || '1. [ ] Kiểm tra kỹ nội dung email gốc và phản hồi đúng hạn.'}

### Lưu ý kiểm duyệt dữ liệu cá nhân
${
  analysis?.detectedPersonalDataFields.length
    ? `Phát hiện **${analysis.detectedPersonalDataFields.length} trường dữ liệu cá nhân** liên quan. Hệ thống đã chuyển sang Agent chuyên trách có cổng phê duyệt (HITL) để đảm bảo an toàn.`
    : 'Không yêu cầu cung cấp dữ liệu cá nhân nhạy cảm.'
}`,
  };
}

export async function executeSubAgentTask(params: {
  email: EmailMessage;
  agent: SpawnedSubAgent;
  profile: FTUStudentProfile;
  settings: AppSettings;
  approvedFields?: Record<string, string>;
}): Promise<SubAgentArtifact> {
  const { email, agent, profile, settings, approvedFields } = params;

  if (agent.roleType === 'calendar_scheduler') {
    return buildLocalSubAgentArtifact(email, agent, profile, approvedFields);
  }

  const approvedDataSummary = approvedFields
    ? Object.entries(approvedFields)
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n')
    : 'KHÔNG được phép sử dụng dữ liệu cá nhân nhạy cảm trong task này.';

  const attachmentContext = buildAttachmentsPromptSection(email);

  const prompt = `Bạn là Sub-Agent "${agent.name}" (${agent.roleLabel}) trong hệ thống FTU Email AI Agent.
Nhiệm vụ của bạn: ${agent.objective}

Thông tin Email gốc:
- Từ: ${email.fromName} <${email.fromEmail}>
- Tiêu đề: ${email.subject}
- Nội dung: ${email.body}

Nội dung các tệp đính kèm đã bóc tách:
${attachmentContext}

Dữ liệu cá nhân ĐÃ ĐƯỢC NGƯỜI DÙNG PHÊ DUYỆT sử dụng:
${approvedDataSummary}

Hãy tạo kết quả đầu ra hoàn chỉnh, thực tế, chuyên nghiệp bằng tiếng Việt (bám sát chi tiết trong file đính kèm nếu có; nếu là email draft thì viết chuẩn văn phong sinh viên FTU kính gửi thầy cô/phòng ban; nếu là checklist/đề cương/báo cáo bóc tách thì trình bày Markdown rõ ràng). Không giải thích thừa.`;

  try {
    const llmRes = await runActiveLLM(settings, prompt, false);
    if (llmRes && llmRes.text.trim()) {
      if (agent.roleType === 'email_composer' || agent.roleType === 'form_preparer') {
        const fallback = buildLocalSubAgentArtifact(email, agent, profile, approvedFields);
        return {
          type: 'email_draft',
          title: `Bản nháp AI (${llmRes.engine.toUpperCase()}) gửi ${email.fromEmail}`,
          content: llmRes.text.trim(),
          metadata: fallback.metadata,
        };
      }
      return {
        type: agent.roleType === 'policy_researcher' ? 'checklist' : 'markdown',
        title: `${agent.roleLabel} (AI ${llmRes.engine.toUpperCase()})`,
        content: llmRes.text.trim(),
      };
    }
  } catch (err) {
    console.warn('Sub-agent LLM execution failed, using local artifact generator:', err);
  }

  return buildLocalSubAgentArtifact(email, agent, profile, approvedFields);
}
