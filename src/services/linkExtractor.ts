import type { EmailAttachment, EmailLink, EmailLinkType } from '../types/agent';

const URL_REGEX = /https?:\/\/[^\s<>"')\]}]+/gi;

function cleanTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:!?]+$/, '');
}

function classifyLink(url: string, contextSnippet: string): {
  domain: string;
  type: EmailLinkType;
  typeLabel: string;
  isRelevantToTask: boolean;
  relevanceReason: string;
} {
  let domain = '';
  try {
    domain = new URL(url).hostname.toLowerCase();
  } catch {
    domain = url.slice(0, 40);
  }

  const lowerUrl = url.toLowerCase();
  const lowerCtx = contextSnippet.toLowerCase();

  // Ignore common tracking/unsubscribe/footer links
  if (
    /(unsubscribe|optout|tracking|pixel|facebook\.com\/sharer|twitter\.com\/intent|linkedin\.com\/company)/i.test(
      lowerUrl
    ) ||
    /(hủy đăng ký|unsubscribe)/i.test(lowerCtx)
  ) {
    return {
      domain,
      type: 'external_web',
      typeLabel: 'Liên kết phụ / Footer',
      isRelevantToTask: false,
      relevanceReason: 'Liên kết chân trang / mạng xã hội, không liên quan trực tiếp công việc.',
    };
  }

  if (
    domain.includes('docs.google.com') && lowerUrl.includes('/forms/') ||
    domain.includes('forms.gle') ||
    domain.includes('forms.office.com') ||
    domain.includes('forms.microsoft.com')
  ) {
    return {
      domain,
      type: 'google_form',
      typeLabel: 'Biểu mẫu trực tuyến (Form)',
      isRelevantToTask: true,
      relevanceReason: 'Đường link biểu mẫu cần điền thông tin / đăng ký / nộp dữ liệu trực tuyến.',
    };
  }

  if (
    domain.includes('drive.google.com') ||
    domain.includes('docs.google.com') ||
    domain.includes('onedrive.live.com') ||
    domain.includes('sharepoint.com') ||
    /\.(pdf|docx?|xlsx?|pptx?)(\?|$)/i.test(lowerUrl)
  ) {
    return {
      domain,
      type: 'google_drive_doc',
      typeLabel: 'Tài liệu / Biểu mẫu trực tuyến',
      isRelevantToTask: true,
      relevanceReason: 'Liên kết chứa tài liệu hướng dẫn, danh sách hoặc mẫu đơn cần tải về / kiểm tra.',
    };
  }

  if (domain.includes('ftu.edu.vn') || /(elearning|tinchi|qldt|portal|daotao)/i.test(domain)) {
    return {
      domain,
      type: 'ftu_portal',
      typeLabel: 'Cổng thông tin / E-Learning FTU',
      isRelevantToTask: true,
      relevanceReason: 'Hệ thống chính thức của FTU liên quan đến đăng ký, nộp bài hoặc tra cứu quy định.',
    };
  }

  if (
    domain.includes('meet.google.com') ||
    domain.includes('zoom.us') ||
    domain.includes('teams.microsoft.com')
  ) {
    return {
      domain,
      type: 'meeting',
      typeLabel: 'Phòng họp / Hội thảo trực tuyến',
      isRelevantToTask: true,
      relevanceReason: 'Đường link tham gia họp / lớp học / workshop trực tuyến.',
    };
  }

  const hasActionContext = /(đăng ký|nộp|tải|xem chi tiết|điền|truy cập|hướng dẫn|biểu mẫu|tài liệu|khảo sát|link)/i.test(
    lowerCtx
  );

  return {
    domain,
    type: 'external_web',
    typeLabel: 'Trang Web tham khảo',
    isRelevantToTask: hasActionContext,
    relevanceReason: hasActionContext
      ? 'Ngữ cảnh email nhắc đến đường link này để tra cứu hoặc thực hiện thao tác.'
      : 'Đường link tham khảo bổ sung trong nội dung.',
  };
}

function extractLinksFromSingleText(
  text: string,
  source: 'email_body' | 'attachment',
  sourceFilename?: string
): EmailLink[] {
  if (!text) return [];
  const results: EmailLink[] = [];
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    const matches = line.match(URL_REGEX);
    if (!matches) continue;
    for (const rawUrl of matches) {
      const url = cleanTrailingPunctuation(rawUrl);
      const contextSnippet = line.trim().slice(0, 180);
      const meta = classifyLink(url, contextSnippet);
      results.push({
        id: `link-${source}-${results.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
        url,
        domain: meta.domain,
        type: meta.type,
        typeLabel: meta.typeLabel,
        contextSnippet,
        isRelevantToTask: meta.isRelevantToTask,
        relevanceReason: meta.relevanceReason,
        fetchStatus: 'pending',
        source,
        sourceFilename,
      });
    }
  }
  return results;
}

export function extractAllLinksFromEmail(
  body: string,
  attachments: EmailAttachment[] = []
): EmailLink[] {
  const seen = new Set<string>();
  const all: EmailLink[] = [];

  const pushUnique = (items: EmailLink[]) => {
    for (const item of items) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      all.push(item);
    }
  };

  pushUnique(extractLinksFromSingleText(body, 'email_body'));
  for (const att of attachments) {
    if (att.extractedText) {
      pushUnique(extractLinksFromSingleText(att.extractedText, 'attachment', att.filename));
    }
  }
  return all;
}

export async function inspectLinkViaBridge(
  bridgeUrl: string,
  link: EmailLink
): Promise<Partial<EmailLink>> {
  // Forms & meetings generally require login or interactive fill
  if (link.type === 'meeting') {
    return {
      fetchStatus: 'login_required',
      fetchedTitle: `Phòng họp trực tuyến (${link.domain})`,
      fetchedText: 'Link phòng họp trực tuyến — lưu vào lịch Calendar để tham gia đúng giờ.',
    };
  }

  const baseUrl = bridgeUrl.trim().replace(/\/$/, '');
  if (!baseUrl) {
    return { fetchStatus: 'unavailable' };
  }

  try {
    const res = await fetch(`${baseUrl}/api/link/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: link.url }),
    });
    if (!res.ok) {
      return { fetchStatus: 'unavailable' };
    }
    const data = await res.json();
    if (data.login_required) {
      return {
        fetchStatus: 'login_required',
        fetchedTitle: data.title || link.domain,
        fetchedText: data.text || 'Trang yêu cầu đăng nhập (Google/FTU) để xem chi tiết.',
      };
    }
    return {
      fetchStatus: data.text ? 'fetched' : 'unavailable',
      fetchedTitle: data.title || link.domain,
      fetchedText: data.text || '',
    };
  } catch {
    return {
      fetchStatus: link.type === 'google_form' || link.type === 'ftu_portal' ? 'login_required' : 'unavailable',
    };
  }
}

export function detectBodyReferenceHints(body: string): {
  mentionsAttachment: boolean;
  mentionsLinkOrForm: boolean;
  bodyActionLines: string[];
} {
  const lower = body.toLowerCase();
  const mentionsAttachment =
    /(đính kèm|file kèm|tệp kèm|attached|attachment|bảng đính kèm|mẫu đơn kèm|rubric|danh sách kèm|pdf|docx|xlsx)/i.test(
      lower
    );
  const mentionsLinkOrForm =
    /(https?:\/\/|đường link|liên kết|biểu mẫu|google form|điền form|cổng tín chỉ|e-learning|elearning|truy cập)/i.test(
      lower
    );

  const bodyActionLines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length >= 12 &&
        (/^(\d+\.|[-•*])\s+/.test(l) ||
          /(cần |phải |vui lòng |đề nghị |nộp |gửi |điền |đăng ký |kiểm tra |xác nhận |hoàn thiện |tham dự |hạn |deadline)/i.test(
            l
          ))
    )
    .map((l) => l.replace(/^(\d+\.|[-•*])\s*/, '').trim())
    .slice(0, 8);

  return { mentionsAttachment, mentionsLinkOrForm, bodyActionLines };
}
