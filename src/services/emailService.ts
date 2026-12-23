import type { EmailAttachment, EmailMessage } from '../types/agent';
import { base64ToArrayBuffer } from './attachmentParser';

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string;
              error?: string;
              error_description?: string;
              scope?: string;
            }) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

let cachedAccessToken: string | null = null;

export function getCachedGmailToken(): string | null {
  return cachedAccessToken;
}

export function clearCachedGmailToken() {
  cachedAccessToken = null;
}

export function isGisReady(): boolean {
  return Boolean(window.google?.accounts?.oauth2);
}

async function ensureGisLoaded(): Promise<void> {
  if (window.google?.accounts?.oauth2) return;

  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="accounts.google.com/gsi/client"]'
    );
    const timeout = setTimeout(() => {
      reject(
        new Error(
          'Không thể tải thư viện Google Sign-In (accounts.google.com/gsi/client). Kiểm tra mạng, VPN hoặc trình chặn quảng cáo (AdBlock/Brave Shields).'
        )
      );
    }, 8000);

    const check = () => {
      if (window.google?.accounts?.oauth2) {
        clearTimeout(timeout);
        resolve();
      }
    };

    if (existing) {
      const interval = setInterval(() => {
        if (window.google?.accounts?.oauth2) {
          clearInterval(interval);
          clearTimeout(timeout);
          resolve();
        }
      }, 200);
      existing.addEventListener('error', () => {
        clearInterval(interval);
        clearTimeout(timeout);
        reject(new Error('Trình duyệt đã chặn tải Google Identity Services (gsi/client).'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = check;
    script.onerror = () => {
      clearTimeout(timeout);
      reject(new Error('Không thể tải Google Identity Services (gsi/client).'));
    };
    document.head.appendChild(script);
  });
}

function decodeBase64Url(input: string): string {
  try {
    const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const binary = atob(base64 + pad);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function extractBodyFromPayload(payload: any): string {
  if (!payload) return '';
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    const textPart = payload.parts.find((p: any) => p.mimeType === 'text/plain' && p.body?.data);
    if (textPart) return decodeBase64Url(textPart.body.data);
    const htmlPart = payload.parts.find((p: any) => p.mimeType === 'text/html' && p.body?.data);
    if (htmlPart) {
      const html = decodeBase64Url(htmlPart.body.data);
      return html
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    for (const part of payload.parts) {
      const nested = extractBodyFromPayload(part);
      if (nested) return nested;
    }
  }
  return '';
}

function extractAttachmentsFromPayload(payload: any, gmailMessageId: string): EmailAttachment[] {
  const results: EmailAttachment[] = [];
  const walk = (part: any) => {
    if (!part) return;
    if (part.filename && part.filename.trim() && part.body?.attachmentId) {
      results.push({
        id: `gmail-att-${gmailMessageId}-${results.length + 1}`,
        filename: part.filename.trim(),
        mimeType: part.mimeType || 'application/octet-stream',
        sizeBytes: typeof part.body.size === 'number' ? part.body.size : undefined,
        gmailMessageId,
        gmailAttachmentId: part.body.attachmentId,
        extractionStatus: 'pending',
      });
    }
    if (Array.isArray(part.parts)) {
      part.parts.forEach(walk);
    }
  };
  walk(payload);
  return results;
}

export async function downloadGmailAttachmentBuffer(
  accessToken: string,
  gmailMessageId: string,
  gmailAttachmentId: string
): Promise<ArrayBuffer> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      gmailMessageId
    )}/attachments/${encodeURIComponent(gmailAttachmentId)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    throw new Error(await parseGoogleApiError(res, 'Không thể tải tệp đính kèm từ Gmail'));
  }
  const data = await res.json();
  if (!data.data) {
    throw new Error('Tệp đính kèm Gmail không có dữ liệu.');
  }
  return base64ToArrayBuffer(data.data);
}

function parseFromHeader(raw: string): { name: string; email: string } {
  const match = raw.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) {
    return { name: (match[1] || match[2]).trim(), email: match[2].trim() };
  }
  return { name: raw.trim(), email: raw.trim() };
}

async function parseGoogleApiError(res: Response, fallbackLabel: string): Promise<string> {
  let detail = '';
  try {
    const json = await res.json();
    detail = json?.error?.message || json?.error_description || JSON.stringify(json);
  } catch {
    try {
      detail = await res.text();
    } catch {
      detail = '';
    }
  }

  const lower = detail.toLowerCase();
  if (res.status === 401) {
    clearCachedGmailToken();
    return `Phiên đăng nhập Gmail đã hết hạn (401). Hãy bấm "Đăng nhập & Đồng bộ Gmail FTU" để kết nối lại. (${detail})`;
  }
  if (lower.includes('has not been used in project') || lower.includes('disabled')) {
    return `Gmail API chưa được bật trong Google Cloud Project của bạn! Hãy vào Google Cloud Console → APIs & Services → Library → tìm "Gmail API" và bấm Enable. Chi tiết: ${detail}`;
  }
  if (lower.includes('insufficient') || lower.includes('scope')) {
    clearCachedGmailToken();
    return `Tài khoản chưa cấp đủ quyền đọc Gmail (scope). Hãy đăng nhập lại và nhớ tích chọn ô cấp quyền đọc email trên popup Google! Chi tiết: ${detail}`;
  }
  return `${fallbackLabel} (HTTP ${res.status})${detail ? `: ${detail}` : ''}`;
}

export async function connectGoogleGmailOAuth(
  clientId: string,
  includeComposeScope = false
): Promise<{ accessToken: string; emailAddress: string }> {
  const cleanedId = clientId.trim();
  if (!cleanedId) {
    throw new Error('Vui lòng nhập Google OAuth Client ID trước khi kết nối.');
  }
  if (!cleanedId.endsWith('.apps.googleusercontent.com')) {
    throw new Error(
      'Client ID không đúng định dạng! Google OAuth Client ID phải kết thúc bằng ".apps.googleusercontent.com" (không phải Client Secret hay API Key).'
    );
  }

  await ensureGisLoaded();

  const scopes = includeComposeScope
    ? 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose'
    : 'https://www.googleapis.com/auth/gmail.readonly';

  const currentOrigin = window.location.origin;

  const accessToken = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const timer = setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            `Quá thời gian chờ đăng nhập Google (90s). Kiểm tra xem trình duyệt có chặn popup không và đảm bảo Authorized JavaScript origins trên Google Cloud đã thêm chính xác "${currentOrigin}".`
          )
        )
      );
    }, 90000);

    try {
      const tokenClient = window.google!.accounts!.oauth2!.initTokenClient({
        client_id: cleanedId,
        scope: scopes,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            const errCode = resp.error || 'unknown';
            let hint = resp.error_description || '';
            if (errCode === 'access_denied') {
              hint =
                'Google từ chối truy cập: hãy kiểm tra đã thêm email @ftu.edu.vn vào mục Test Users trong OAuth Consent Screen, hoặc quản trị viên FTU đang chặn ứng dụng chưa xác minh (khi đó hãy dùng Cầu nối Python IMAP bên dưới).';
            }
            finish(() =>
              reject(new Error(`Google OAuth trả về lỗi "${errCode}". ${hint}`.trim()))
            );
            return;
          }
          finish(() => resolve(resp.access_token!));
        },
        error_callback: (err) => {
          const type = err?.type || 'popup_error';
          if (type === 'popup_failed_to_open') {
            finish(() =>
              reject(
                new Error(
                  'Trình duyệt đã chặn cửa sổ popup đăng nhập Google! Hãy cho phép Pop-ups cho trang này rồi bấm lại.'
                )
              )
            );
          } else if (type === 'popup_closed') {
            finish(() =>
              reject(
                new Error(
                  `Cửa sổ đăng nhập Google đã bị đóng trước khi hoàn tất. Nếu popup báo "origin_mismatch" hoặc "400 invalid_request", hãy thêm chính xác origin "${currentOrigin}" (KHÔNG có dấu / hoặc đường dẫn phía sau) vào Authorized JavaScript origins trên Google Cloud Console.`
                )
              )
            );
          } else {
            finish(() =>
              reject(
                new Error(
                  `Lỗi popup Google OAuth (${type}): ${err?.message || 'Kiểm tra Client ID và Authorized JavaScript origins.'}`
                )
              )
            );
          }
        },
      });

      tokenClient.requestAccessToken({ prompt: 'select_account consent' });
    } catch (e: any) {
      finish(() => reject(new Error(`Không thể khởi tạo Google OAuth Client: ${e?.message || e}`)));
    }
  });

  cachedAccessToken = accessToken;

  const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!profileRes.ok) {
    throw new Error(await parseGoogleApiError(profileRes, 'Không thể đọc thông tin tài khoản Gmail'));
  }
  const profileJson = await profileRes.json();
  return {
    accessToken,
    emailAddress: profileJson.emailAddress || 'ftu-user@ftu.edu.vn',
  };
}

export async function fetchGmailMessages(params: {
  accessToken: string;
  query?: string;
  maxResults?: number;
}): Promise<EmailMessage[]> {
  const q = encodeURIComponent(params.query || 'in:inbox');
  const max = params.maxResults || 12;

  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${max}&q=${q}`,
    {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );
  if (!listRes.ok) {
    throw new Error(await parseGoogleApiError(listRes, 'Lỗi khi tải danh sách email Gmail'));
  }
  const listData = await listRes.json();
  const messages: Array<{ id: string }> = listData.messages || [];

  const detailed = await Promise.all(
    messages.map(async (m) => {
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`,
        {
          headers: { Authorization: `Bearer ${params.accessToken}` },
        }
      );
      if (!res.ok) return null;
      const data = await res.json();
      const headers: Array<{ name: string; value: string }> = data.payload?.headers || [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

      const fromParsed = parseFromHeader(getHeader('From') || 'unknown@ftu.edu.vn');
      const subject = getHeader('Subject') || '(Không có tiêu đề)';
      const dateRaw = getHeader('Date');
      const toEmail = getHeader('To') || '';
      const body = extractBodyFromPayload(data.payload) || data.snippet || '';
      const attachments = extractAttachmentsFromPayload(data.payload, data.id);

      const msg: EmailMessage = {
        id: `gmail-${data.id}`,
        source: 'gmail',
        fromName: fromParsed.name,
        fromEmail: fromParsed.email,
        toEmail,
        subject,
        receivedAt: dateRaw ? new Date(dateRaw).toISOString() : new Date().toISOString(),
        snippet: data.snippet || body.slice(0, 140),
        body,
        attachments,
        isUnread: Array.isArray(data.labelIds) && data.labelIds.includes('UNREAD'),
        status: 'unprocessed',
        subAgents: [],
      };
      return msg;
    })
  );

  return detailed.filter((item): item is EmailMessage => item !== null);
}

export async function createGmailDraft(params: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  const rawMime = [
    `To: ${params.to}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(params.subject)))}?=`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    params.body,
  ].join('\r\n');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        raw: encodeBase64Url(rawMime),
      },
    }),
  });

  if (!res.ok) {
    throw new Error(await parseGoogleApiError(res, 'Không thể tạo Gmail Draft'));
  }
  return res.json();
}

export async function checkImapBridgeHealth(bridgeUrl: string): Promise<{ ok: boolean; message: string }> {
  const baseUrl = bridgeUrl.trim().replace(/\/$/, '');
  try {
    const res = await fetch(`${baseUrl}/health`, { method: 'GET' });
    if (!res.ok) {
      return { ok: false, message: `Bridge phản hồi lỗi HTTP ${res.status}.` };
    }
    const data = await res.json();
    return {
      ok: true,
      message: `Đã kết nối IMAP Bridge (${data.service || 'OK'}) tại ${baseUrl}.`,
    };
  } catch {
    const isHttps = window.location.protocol === 'https:';
    return {
      ok: false,
      message: isHttps
        ? `Không kết nối được tới ${baseUrl}. Hãy đảm bảo bạn đã chạy "python backend/imap_bridge.py" trên máy (lưu ý: nếu trình duyệt chặn HTTPS → HTTP localhost, hãy mở bản cục bộ http://localhost:5173 hoặc dùng Gmail OAuth).`
        : `Không kết nối được tới ${baseUrl}. Hãy mở terminal và chạy: python backend/imap_bridge.py`,
    };
  }
}

export async function fetchFromImapBridge(params: {
  bridgeUrl: string;
  email: string;
  appPassword: string;
  limit?: number;
}): Promise<EmailMessage[]> {
  const baseUrl = params.bridgeUrl.trim().replace(/\/$/, '');
  const cleanPass = params.appPassword.replace(/\s+/g, '').trim();

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/imap/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email.trim(),
        app_password: cleanPass,
        limit: params.limit || 12,
      }),
    });
  } catch {
    const isHttps = window.location.protocol === 'https:';
    throw new Error(
      isHttps
        ? `Không thể gọi tới IMAP Bridge (${baseUrl}) từ trang HTTPS. Hãy chạy "python backend/imap_bridge.py" trên máy và mở trang ở chế độ cục bộ (http://localhost:5173), hoặc dùng Gmail OAuth 2.0 ở Mục 2.`
        : `Không thể kết nối tới IMAP Bridge tại ${baseUrl}. Bạn chưa khởi chạy cầu nối Python — hãy chạy lệnh: python backend/imap_bridge.py`
    );
  }

  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json.detail || JSON.stringify(json);
    } catch {
      detail = await res.text();
    }
    throw new Error(`Lỗi IMAP Bridge (${res.status}): ${detail}`);
  }
  const data = await res.json();
  return (data.emails || []).map((e: any, idx: number) => ({
    id: e.id || `imap-${Date.now()}-${idx}`,
    source: 'imap' as const,
    fromName: e.from_name || e.from_email || 'FTU Mail',
    fromEmail: e.from_email || 'unknown@ftu.edu.vn',
    toEmail: e.to_email || params.email,
    subject: e.subject || '(Không tiêu đề)',
    receivedAt: e.received_at || new Date().toISOString(),
    snippet: (e.body || '').slice(0, 160),
    body: e.body || '',
    attachments: Array.isArray(e.attachments)
      ? e.attachments.map((att: any, aIdx: number) => ({
          id: `imap-att-${idx}-${aIdx}-${Date.now()}`,
          filename: att.filename || `attachment-${aIdx + 1}`,
          mimeType: att.mime_type || 'application/octet-stream',
          sizeBytes: att.size_bytes,
          base64Data: att.base64_data,
          extractionStatus: 'pending' as const,
        }))
      : [],
    isUnread: true,
    status: 'unprocessed' as const,
    subAgents: [],
  }));
}

export function parseEmlFile(rawText: string, fallbackName = 'imported.eml'): EmailMessage {
  const lines = rawText.split(/\r?\n/);
  const headers: Record<string, string> = {};
  let bodyStartIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      bodyStartIdx = i + 1;
      break;
    }
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim().toLowerCase();
      const val = line.slice(colonIdx + 1).trim();
      headers[key] = val;
    }
  }

  const fromParsed = parseFromHeader(headers['from'] || 'ftu-sender@ftu.edu.vn');
  const body = lines.slice(bodyStartIdx).join('\n').trim() || rawText;
  const subject = headers['subject'] || fallbackName.replace(/\.eml$/i, '');

  return {
    id: `eml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    source: 'manual',
    fromName: fromParsed.name,
    fromEmail: fromParsed.email,
    toEmail: headers['to'] || 'student@ftu.edu.vn',
    subject,
    receivedAt: headers['date'] ? new Date(headers['date']).toISOString() : new Date().toISOString(),
    snippet: body.slice(0, 150),
    body,
    isUnread: true,
    status: 'unprocessed',
    subAgents: [],
  };
}
