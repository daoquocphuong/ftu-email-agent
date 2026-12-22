import type { EmailMessage } from '../types/agent';

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string }) => void;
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
      return html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    for (const part of payload.parts) {
      const nested = extractBodyFromPayload(part);
      if (nested) return nested;
    }
  }
  return '';
}

function parseFromHeader(raw: string): { name: string; email: string } {
  const match = raw.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) {
    return { name: (match[1] || match[2]).trim(), email: match[2].trim() };
  }
  return { name: raw.trim(), email: raw.trim() };
}

export async function connectGoogleGmailOAuth(clientId: string): Promise<{ accessToken: string; emailAddress: string }> {
  if (!clientId.trim()) {
    throw new Error('Vui lòng nhập Google OAuth Client ID trong phần Cài đặt trước khi kết nối.');
  }
  if (!window.google?.accounts?.oauth2) {
    throw new Error('Google Identity Services chưa tải xong. Vui lòng kiểm tra kết nối mạng và tải lại trang.');
  }

  const accessToken = await new Promise<string>((resolve, reject) => {
    const tokenClient = window.google!.accounts!.oauth2!.initTokenClient({
      client_id: clientId.trim(),
      scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose',
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'Người dùng đã hủy đăng nhập Google OAuth.'));
          return;
        }
        resolve(resp.access_token);
      },
    });
    tokenClient.requestAccessToken({ prompt: 'consent' });
  });

  cachedAccessToken = accessToken;

  const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!profileRes.ok) {
    throw new Error('Không thể đọc thông tin tài khoản Gmail. Kiểm tra lại Gmail API đã bật trên Google Cloud chưa.');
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
    throw new Error(`Lỗi khi tải danh sách email Gmail (${listRes.status}).`);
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
    const errText = await res.text();
    throw new Error(`Không thể tạo Gmail Draft (${res.status}): ${errText}`);
  }
  return res.json();
}

export async function fetchFromImapBridge(params: {
  bridgeUrl: string;
  email: string;
  appPassword: string;
  limit?: number;
}): Promise<EmailMessage[]> {
  const baseUrl = params.bridgeUrl.replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/imap/fetch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: params.email,
      app_password: params.appPassword,
      limit: params.limit || 10,
    }),
  });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`Lỗi kết nối IMAP Bridge (${res.status}): ${msg}`);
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
