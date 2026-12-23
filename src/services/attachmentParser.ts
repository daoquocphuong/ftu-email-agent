import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AttachmentInsight, EmailAttachment, FTUStudentProfile } from '../types/agent';
import { detectPersonalDataInText } from '../utils/piiGuard';

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const normalized = base64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const maxPages = Math.min(pdf.numPages, 25);
  const pages: string[] = [];

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item: any) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    pages.push(`--- Trang ${p}/${pdf.numPages} ---\n${strings.join(' ')}`);
  }

  if (pdf.numPages > maxPages) {
    pages.push(`\n[...Đã cắt bớt sau ${maxPages}/${pdf.numPages} trang để tối ưu ngữ cảnh AI...]`);
  }
  return pages.join('\n\n').trim();
}

async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const mammoth = await import('mammoth');
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  return (result.value || '').trim();
}

async function extractExcelText(buffer: ArrayBuffer): Promise<string> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sections: string[] = [];

  for (const sheetName of workbook.SheetNames.slice(0, 6)) {
    const sheet = workbook.Sheets[sheetName];
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    const lines = csv.split(/\r?\n/).filter((l) => l.trim().replace(/,/g, '') !== '');
    const limited = lines.slice(0, 120);
    sections.push(
      `=== Sheet: ${sheetName} (${lines.length} dòng) ===\n${limited.join('\n')}${
        lines.length > 120 ? `\n[...còn ${lines.length - 120} dòng khác...]` : ''
      }`
    );
  }
  return sections.join('\n\n').trim();
}

export async function extractTextFromFileBuffer(
  filename: string,
  mimeType: string,
  buffer: ArrayBuffer
): Promise<{ text: string; status: EmailAttachment['extractionStatus']; note?: string }> {
  const ext = getExtension(filename);
  try {
    if (ext === 'pdf' || mimeType.includes('pdf')) {
      const text = await extractPdfText(buffer);
      return text
        ? { text, status: 'extracted', note: 'Đã trích xuất văn bản PDF' }
        : {
            text: '',
            status: 'unsupported',
            note: 'PDF dạng ảnh scan (không có lớp text nhúng). Cần OCR hoặc đọc thủ công.',
          };
    }

    if (
      ext === 'docx' ||
      mimeType.includes('wordprocessingml.document')
    ) {
      const text = await extractDocxText(buffer);
      return { text, status: 'extracted', note: 'Đã bóc tách nội dung Word (.docx)' };
    }

    if (
      ext === 'xlsx' ||
      ext === 'xls' ||
      mimeType.includes('spreadsheetml') ||
      mimeType.includes('ms-excel')
    ) {
      const text = await extractExcelText(buffer);
      return { text, status: 'extracted', note: 'Đã bóc tách bảng dữ liệu Excel' };
    }

    if (
      ['txt', 'md', 'csv', 'json', 'xml', 'html', 'htm', 'ics', 'log'].includes(ext) ||
      mimeType.startsWith('text/')
    ) {
      const text = new TextDecoder('utf-8').decode(new Uint8Array(buffer)).trim();
      return { text, status: 'extracted', note: `Đã đọc tệp văn bản (.${ext || 'txt'})` };
    }

    return {
      text: '',
      status: 'unsupported',
      note: `Định dạng .${ext || mimeType} chưa hỗ trợ bóc tách text trực tiếp trên trình duyệt (hỗ trợ PDF, DOCX, XLSX, CSV, TXT).`,
    };
  } catch (err: any) {
    return {
      text: '',
      status: 'error',
      note: `Lỗi khi đọc tệp ${filename}: ${err?.message || 'Không xác định'}`,
    };
  }
}

export async function parseUploadedAttachmentFile(file: File): Promise<EmailAttachment> {
  const buffer = await file.arrayBuffer();
  const extracted = await extractTextFromFileBuffer(file.name, file.type || '', buffer);
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    extractedText: extracted.text,
    extractionStatus: extracted.status,
    extractionNote: extracted.note,
  };
}

export function normalizeLegacyAttachments(raw: any): EmailAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    if (typeof item === 'string') {
      return {
        id: `legacy-att-${idx}-${item}`,
        filename: item,
        mimeType: 'application/octet-stream',
        extractionStatus: 'pending' as const,
      };
    }
    return item as EmailAttachment;
  });
}

/**
 * Local Vietnamese deep analyzer for a single extracted attachment text.
 * Finds hidden deadlines, detailed requirements/rules, PII requirements,
 * and checks whether the current FTU student (MSSV / fullName) appears in the file!
 */
export function analyzeAttachmentLocally(
  att: EmailAttachment,
  profile: FTUStudentProfile
): AttachmentInsight {
  const text = att.extractedText || '';
  if (!text.trim()) {
    return {
      attachmentId: att.id,
      filename: att.filename,
      summary: att.extractionNote || 'Chưa có nội dung văn bản để phân tích.',
      extractedTasks: [],
      deadlinesFound: [],
      piiFieldsFound: [],
    };
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Check if the user's MSSV or Full Name is inside the attachment (e.g. Excel scholarship / exam list!)
  let matchedStudentNote: string | undefined;
  const studentId = profile.studentId.trim();
  const fullNameLower = profile.fullName.trim().toLowerCase();
  const matchedLine = lines.find(
    (l) =>
      (studentId && l.includes(studentId)) ||
      (fullNameLower.length > 4 && l.toLowerCase().includes(fullNameLower))
  );
  if (matchedLine) {
    matchedStudentNote = `Tìm thấy thông tin của bạn (${profile.studentId} - ${profile.fullName}) trong tệp: "${matchedLine.slice(0, 140)}"`;
  }

  // 2. Find all dates / deadlines mentioned inside the attachment
  const dateRegex =
    /(?:(?:\d{1,2})[h:]\d{2}\s*(?:[-–]\s*\d{1,2}[h:]\d{2})?\s*,?\s*)?(?:ngày\s+)?\d{1,2}\/\d{1,2}\/\d{4}/gi;
  const deadlinesSet = new Set<string>();
  for (const line of lines) {
    if (/(hạn|deadline|trước|đến|mở cổng|đợt|chậm nhất|nộp|lịch|khung giờ)/i.test(line)) {
      const m = line.match(dateRegex);
      if (m) {
        deadlinesSet.add(`${m[0]} — ${line.slice(0, 95)}`);
      }
    }
  }
  const deadlinesFound = Array.from(deadlinesSet).slice(0, 5);

  // 3. Extract detailed tasks / rules / formatting / naming conventions
  const taskLines: string[] = [];
  for (const line of lines) {
    if (
      /^(\d+\.|[-•*]|Bước\s+\d+|Yêu cầu|Quy định|Lưu ý|Đặt tên file|Cú pháp|Tiêu chí|Hồ sơ)/i.test(line) ||
      /(bắt buộc|phải nộp|cần chuẩn bị|quy cách|turnitin|đặt tên file|mã học phần|chi nhánh|trích dẫn)/i.test(line)
    ) {
      const cleaned = line.replace(/^(\d+\.|[-•*])\s*/, '').trim();
      if (cleaned.length >= 12 && !taskLines.includes(cleaned)) {
        taskLines.push(cleaned);
      }
    }
  }

  const piiFieldsFound = detectPersonalDataInText(text);

  const summaryParts: string[] = [];
  if (matchedStudentNote) summaryParts.push('Có tên/MSSV của bạn trong danh sách.');
  if (deadlinesFound.length > 0) summaryParts.push(`Phát hiện ${deadlinesFound.length} mốc thời gian/hạn chót chi tiết.`);
  if (taskLines.length > 0) summaryParts.push(`Bóc tách được ${Math.min(taskLines.length, 6)} yêu cầu/quy định cụ thể.`);
  if (piiFieldsFound.length > 0) summaryParts.push(`Yêu cầu ${piiFieldsFound.length} trường dữ liệu cá nhân.`);

  return {
    attachmentId: att.id,
    filename: att.filename,
    summary:
      summaryParts.length > 0
        ? summaryParts.join(' ')
        : `Đã rà soát ${lines.length} dòng nội dung từ ${att.filename}.`,
    extractedTasks: taskLines.slice(0, 6),
    deadlinesFound,
    piiFieldsFound,
    matchedStudentNote,
  };
}
