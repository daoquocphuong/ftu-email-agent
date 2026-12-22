import type {
  AppSettings,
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
        content: 'Bạn là Hệ thống Multi-Agent AI chuyên phân tích email Trường Đại học Ngoại thương (FTU). Trả lời chính xác bằng tiếng Việt.',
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

async function runActiveLLM(settings: AppSettings, prompt: string, jsonMode = false): Promise<{ text: string; engine: 'gemini' | 'openai' } | null> {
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

// ---------- Local Vietnamese NLP / Heuristic Orchestration Engine ----------

function parseVietnameseDeadline(text: string): { hasDeadline: boolean; isoDate?: string; displayText: string; urgencyNote?: string } {
  // Match patterns like "14h00 - 16h30, Thứ Ba ngày 29/12/2026" or "17h00 ngày 25/12/2026" or "23:59 ngày 28/12/2026"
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

function buildLocalAnalysisAndPlan(email: EmailMessage, strictPiiApproval: boolean): PlannedAnalysisResult {
  const combined = `${email.subject}\n${email.body}`;
  const lower = combined.toLowerCase();
  const isNewsletter = /(bản tin tự động|không cần phản hồi|điểm tin nổi bật|newsletter)/i.test(lower);

  const category = inferCategory(email);
  const deadline = parseVietnameseDeadline(combined);
  const piiFields =
    category === 'su_kien' && /không yêu cầu nộp hồ sơ/i.test(lower)
      ? []
      : detectPersonalDataInText(combined);

  if (isNewsletter) {
    return {
      analysis: {
        hasActionableTask: false,
        category: 'thong_tin',
        priority: 'none',
        summary: 'Email bản tin cập nhật thông tin chung của FTU, không phát sinh đầu việc hay hạn chót cần thực hiện.',
        problemStatement: 'Không có công việc cần giải quyết.',
        deadline: { hasDeadline: false, displayText: 'Không có' },
        keyRequirements: ['Đọc tham khảo (không yêu cầu phản hồi).'],
        detectedPersonalDataFields: [],
        analyzedAt: new Date().toISOString(),
        engineUsed: 'local-engine',
      },
      subAgents: [],
    };
  }

  let priority: TaskPriority = 'medium';
  if (/(khẩn|loại khỏi danh sách|ảnh hưởng danh sách dự thi)/i.test(lower)) priority = 'urgent';
  else if (deadline.hasDeadline && (category === 'hoc_bong_ctct' || category === 'dao_tao' || category === 'tai_chinh' || category === 'hoc_thuat')) {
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

  const keyRequirements =
    requirementLines.length > 0
      ? requirementLines
      : ['Rà soát nội dung email và hoàn thành đúng thời hạn yêu cầu.'];

  const categoryProblemMap: Record<EmailCategory, string> = {
    hoc_bong_ctct: 'Hoàn thiện và gửi email xác nhận hồ sơ Học bổng KKHT kèm thông tin định danh & tài khoản BIDV trước hạn chót.',
    dao_tao: 'Kiểm tra kế hoạch tín chỉ HK2, đặt lịch mở cổng đăng ký và chuẩn bị đơn đề nghị mở lớp (nếu thiếu môn).',
    hoc_thuat: 'Lập cấu trúc bài tiểu luận theo đúng rubric, kiểm soát đạo văn Turnitin và chuẩn bị email xác nhận nộp bài.',
    tai_chinh: 'Đối chiếu trạng thái công nợ học phí HK1 trên cổng FTU và chuẩn bị hồ sơ/email phản hồi nếu có chênh lệch.',
    su_kien: 'Đánh giá giá trị sự kiện (+5 ĐRL) và thêm lịch tham dự vào Calendar cá nhân.',
    thong_tin: 'Tổng hợp yêu cầu và lập kế hoạch thực hiện công việc từ email FTU.',
  };

  const summaryMap: Record<EmailCategory, string> = {
    hoc_bong_ctct: `Phòng CTCT&SV yêu cầu xác nhận hồ sơ học bổng KKHT (GPA, ĐRL, CCCD, STK BIDV) trước ${deadline.displayText}.`,
    dao_tao: `Phòng QLĐT thông báo lịch đăng ký tín chỉ bổ sung và nhận đơn mở lớp HK2 hạn ${deadline.displayText}.`,
    hoc_thuat: `Giảng viên nhắc nộp tiểu luận cuối kỳ KTE309 kèm kiểm tra Turnitin <20% trước ${deadline.displayText}.`,
    tai_chinh: `Phòng Tài chính - Kế toán yêu cầu đối chiếu công nợ học phí HK1 trước ${deadline.displayText}.`,
    su_kien: `Lời mời tham dự Workshop AI & Data Analytics tại D201 (${deadline.displayText}), cộng 5 điểm rèn luyện.`,
    thong_tin: `Email từ ${email.fromName} có đầu việc cần xử lý${deadline.hasDeadline ? ` (hạn ${deadline.displayText})` : ''}.`,
  };

  // Dynamically spawn specialized sub-agents based on task requirements
  const subAgents: SpawnedSubAgent[] = [];
  const mkId = (suffix: string) => `${email.id}-agent-${suffix}`;

  // 1. Policy / Checklist Research Sub-Agent (No PII needed -> runs autonomously)
  subAgents.push({
    id: mkId('research'),
    name: 'Policy & Checklist Agent',
    roleType: 'policy_researcher',
    roleLabel: 'Phân tích yêu cầu & Checklist',
    objective: `Bóc tách toàn bộ điều kiện, quy định và tạo danh sách kiểm tra chi tiết cho "${email.subject.slice(0, 55)}..."`,
    status: 'queued',
    requiresApproval: false,
    sensitiveFields: [],
    logs: [],
  });

  // 2. Calendar & Deadline Sub-Agent (if deadline exists, no PII needed)
  if (deadline.hasDeadline) {
    subAgents.push({
      id: mkId('calendar'),
      name: 'Deadline Scheduler Agent',
      roleType: 'calendar_scheduler',
      roleLabel: 'Lập lịch & Tạo file .ICS',
      objective: `Tạo sự kiện nhắc nhở tự động trước 24h cho mốc ${deadline.displayText} (xuất file .ics).`,
      status: 'queued',
      requiresApproval: false,
      sensitiveFields: [],
      logs: [],
    });
  }

  // 3. Domain-specific non-PII Sub-Agent (e.g., Academic Outline Agent)
  if (category === 'hoc_thuat') {
    subAgents.push({
      id: mkId('outline'),
      name: 'Academic Outline Agent',
      roleType: 'document_drafter',
      roleLabel: 'Lập dàn ý & Rubric chuẩn FTU',
      objective: 'Xây dựng đề cương chi tiết bài tiểu luận EVFTA (12-15 trang, chuẩn APA 7th) và checklist Turnitin < 20%.',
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
        ? `Điền thông tin cá nhân (${piiFields.length} trường nhạy cảm) vào mẫu xác nhận và soạn email gửi ${email.fromEmail}.`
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
      deadline,
      keyRequirements,
      detectedPersonalDataFields: piiFields,
      analyzedAt: new Date().toISOString(),
      engineUsed: 'local-engine',
    },
    subAgents,
  };
}

export async function analyzeEmailAndPlanAgents(
  email: EmailMessage,
  settings: AppSettings
): Promise<PlannedAnalysisResult> {
  const prompt = `Phân tích email FTU sau và trả về DUY NHẤT một JSON hợp lệ theo schema dưới đây.

EMAIL:
- Từ: ${email.fromName} <${email.fromEmail}>
- Tiêu đề: ${email.subject}
- Thời gian nhận: ${email.receivedAt}
- Nội dung:
${email.body}

JSON SCHEMA (trả về tiếng Việt tự nhiên):
{
  "hasActionableTask": boolean,
  "category": "dao_tao" | "hoc_bong_ctct" | "hoc_thuat" | "tai_chinh" | "su_kien" | "thong_tin",
  "priority": "urgent" | "high" | "medium" | "low" | "none",
  "summary": "Tóm tắt ngắn gọn 1-2 câu",
  "problemStatement": "Phân tích rõ công việc cốt lõi cần giải quyết là gì",
  "deadline": {
    "hasDeadline": boolean,
    "isoDate": "YYYY-MM-DDTHH:mm:00+07:00 hoặc null",
    "displayText": "VD: 17:00 ngày 25/12/2026 hoặc Không có",
    "urgencyNote": "Ghi chú mức độ gấp"
  },
  "keyRequirements": ["Yêu cầu 1", "Yêu cầu 2"],
  "detectedPersonalDataFields": ["fullName" | "studentId" | "ftuEmail" | "phone" | "citizenId" | "faculty" | "className" | "bankAccount" | "gpa" | "drlScore" | "externalEmailSend"],
  "subAgents": [
    {
      "name": "Tên Agent con ngắn gọn",
      "roleType": "policy_researcher" | "calendar_scheduler" | "document_drafter" | "email_composer" | "form_preparer" | "verifier",
      "roleLabel": "Vai trò bằng tiếng Việt",
      "objective": "Mục tiêu cụ thể của task con này",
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
      const heuristicPii = detectPersonalDataInText(`${email.subject}\n${email.body}`);
      const mergedPii = Array.from(
        new Set<PersonalDataField>([
          ...(Array.isArray(parsed.detectedPersonalDataFields) ? parsed.detectedPersonalDataFields : []),
          ...heuristicPii,
        ])
      );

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
            id: `${email.id}-llm-agent-${idx + 1}`,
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
          analyzedAt: new Date().toISOString(),
          engineUsed: llmRes.engine,
        },
        subAgents,
      };
    }
  } catch (err) {
    console.warn('LLM analysis failed, falling back to local engine:', err);
  }

  return buildLocalAnalysisAndPlan(email, settings.strictPiiApproval);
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

  if (agent.roleType === 'calendar_scheduler') {
    const ics = generateIcsContent({
      title: email.subject,
      description: `${analysis?.problemStatement || email.snippet}\nNgười gửi: ${email.fromName} (${email.fromEmail})`,
      deadlineIso: analysis?.deadline.isoDate,
      location: analysis?.category === 'su_kien' ? 'Hội trường D201 - FTU (91 Chùa Láng)' : 'Cổng thông tin & Email FTU',
    });
    return {
      type: 'ics_calendar',
      title: `Lịch nhắc hạn: ${analysis?.deadline.displayText || 'Deadline FTU'}`,
      content: ics,
      metadata: {
        eventStartIso: analysis?.deadline.isoDate,
        eventLocation: analysis?.category === 'su_kien' ? 'Hội trường D201 - FTU' : 'Online / FTU Portal',
      },
    };
  }

  if (agent.roleType === 'document_drafter') {
    return {
      type: 'markdown',
      title: 'Đề cương Tiểu luận KTE309 (Chuẩn APA 7th - FTU)',
      content: `# Đề cương Tiểu luận: Tác động của EVFTA đến Xuất khẩu Nông sản/Dệt may Việt Nam (2020–2026)

**Thông số chuẩn FTU:** 12–15 trang A4 | Times New Roman 13 | Trích dẫn APA 7th | Turnitin < 20%

## Cấu trúc khuyến nghị
1. **Lời mở đầu (1.5 trang)**
   - Tính cấp thiết của nghiên cứu sau 6 năm thực thi EVFTA (2020–2026).
   - Mục tiêu, đối tượng, phạm vi và phương pháp nghiên cứu định lượng + phân tích dữ liệu thứ cấp (Tổng cục Hải quan, Eurostat).
2. **Chương 1: Cơ sở lý luận & Cam kết thuế quan trong EVFTA (3 trang)**
   - Lộ trình cắt giảm thuế quan đối với nhóm hàng nông sản/dệt may.
   - Quy tắc xuất xứ (Rules of Origin) và hàng rào kỹ thuật (SPS, TBT, CBAM/EUDR).
3. **Chương 2: Thực trạng xuất khẩu Việt Nam sang EU giai đoạn 2020–2026 (5 trang)**
   - Phân tích kim ngạch, tốc độ tăng trưởng và tỷ lệ tận dụng ưu đãi C/O mẫu EUR.1.
   - Điểm nghẽn: Chi phí tuân thủ xanh, truy xuất nguồn gốc, năng lực doanh nghiệp SME.
4. **Chương 3: Giải pháp & Khuyến nghị cho doanh nghiệp Việt Nam (3.5 trang)**
   - Tối ưu chuỗi cung ứng đáp ứng quy tắc xuất xứ.
   - Chuyển đổi xanh và số hóa quản trị xuất khẩu.
5. **Kết luận & Danh mục Tài liệu tham khảo chuẩn APA 7th (1.5 trang)**

## Checklist kiểm tra trước khi nộp (trước ${analysis?.deadline.displayText || 'deadline'})
- [ ] Chạy kiểm tra đạo văn Turnitin (< 20%) và xuất biên bản PDF.
- [ ] Xuất bài tiểu luận sang định dạng PDF đúng quy ước đặt tên file của lớp.
- [ ] Nộp file lên FTU E-Learning và gửi email xác nhận cho giảng viên.`,
    };
  }

  if (agent.roleType === 'email_composer' || agent.roleType === 'form_preparer') {
    let draftSubject = `Re: ${email.subject}`;
    if (analysis?.category === 'hoc_bong_ctct') {
      draftSubject = `[XAC NHAN HB KKHT] - ${studentId} - ${fullName}`;
    } else if (analysis?.category === 'dao_tao') {
      draftSubject = `[DE NGHI MO LOP HK2] - ${studentId} - ${fullName}`;
    } else if (analysis?.category === 'hoc_thuat') {
      draftSubject = `[NOP TIEU LUAN KTE309] - ${studentId} - ${fullName} - ${className}`;
    } else if (analysis?.category === 'tai_chinh') {
      draftSubject = `[DOI CHIEU HOC PHI HK1] - ${studentId} - ${fullName}`;
    }

    const piiBlockLines: string[] = [
      `- Họ và tên: ${fullName}`,
      `- Mã số sinh viên (MSSV): ${studentId}`,
      `- Khoa / Viện: ${faculty}`,
      `- Lớp hành chính: ${className}`,
    ];
    if (agent.sensitiveFields.includes('phone')) piiBlockLines.push(`- Số điện thoại liên hệ: ${phone}`);
    if (agent.sensitiveFields.includes('citizenId')) piiBlockLines.push(`- Số CCCD: ${citizenId}`);
    if (agent.sensitiveFields.includes('gpa')) piiBlockLines.push(`- GPA học kỳ: ${gpa}`);
    if (agent.sensitiveFields.includes('drlScore')) piiBlockLines.push(`- Điểm rèn luyện: ${drl}`);
    if (agent.sensitiveFields.includes('bankAccount')) piiBlockLines.push(`- Tài khoản ngân hàng: ${bankAccount}`);

    const body = `Kính gửi ${email.fromName},

Em là ${fullName}, sinh viên lớp ${className} (${faculty}), Trường Đại học Ngoại thương.

Căn cứ theo thông báo "${email.subject}", em xin gửi email này để xác nhận và cung cấp đầy đủ thông tin theo yêu cầu của Quý Phòng/Thầy Cô như sau:

${piiBlockLines.join('\n')}

Em đã kiểm tra kỹ các thông tin trên là hoàn toàn chính xác. Kính mong Quý Phòng/Thầy Cô xem xét và xác nhận giúp em.

Em xin trân trọng cảm ơn!

Trân trọng,
${fullName}
MSSV: ${studentId} | SĐT: ${phone}`;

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
    title: `Báo cáo phân tích & Checklist hành động`,
    content: `### Phân tích bài toán
${analysis?.problemStatement || email.snippet}

### Mốc thời gian quan trọng
- **Deadline:** ${analysis?.deadline.displayText || 'Không nêu rõ'} ${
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

  // Calendar scheduler always produces valid deterministic .ics
  if (agent.roleType === 'calendar_scheduler') {
    return buildLocalSubAgentArtifact(email, agent, profile, approvedFields);
  }

  const approvedDataSummary = approvedFields
    ? Object.entries(approvedFields)
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n')
    : 'KHÔNG được phép sử dụng dữ liệu cá nhân nhạy cảm trong task này.';

  const prompt = `Bạn là Sub-Agent "${agent.name}" (${agent.roleLabel}) trong hệ thống FTU Email AI Agent.
Nhiệm vụ của bạn: ${agent.objective}

Thông tin Email gốc:
- Từ: ${email.fromName} <${email.fromEmail}>
- Tiêu đề: ${email.subject}
- Nội dung: ${email.body}

Dữ liệu cá nhân ĐÃ ĐƯỢC NGƯỜI DÙNG PHÊ DUYỆT sử dụng:
${approvedDataSummary}

Hãy tạo kết quả đầu ra hoàn chỉnh, thực tế, chuyên nghiệp bằng tiếng Việt (nếu là email draft thì viết chuẩn văn phong sinh viên FTU kính gửi thầy cô/phòng ban; nếu là checklist/đề cương thì trình bày Markdown rõ ràng). Không giải thích thừa.`;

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
