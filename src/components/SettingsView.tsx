import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Cpu,
  KeyRound,
  Mail,
  RefreshCw,
  Server,
  Shield,
  Stethoscope,
  Trash2,
  Unplug,
} from 'lucide-react';
import { useState } from 'react';
import { checkImapBridgeHealth, isGisReady } from '../services/emailService';
import type { AppSettings } from '../types/agent';

interface SettingsViewProps {
  settings: AppSettings;
  defaultFtuEmail: string;
  onUpdateSettings: (next: AppSettings) => void;
  onConnectGmail: (query: string) => Promise<number>;
  onDisconnectGmail: () => void;
  onSyncImap: (email: string, appPassword: string) => Promise<number>;
  onClearAllEmails: () => void;
  onOpenInbox: () => void;
  isSyncing: boolean;
  gmailError: string | null;
  imapError: string | null;
  syncSuccess: { source: 'gmail' | 'imap'; count: number; message: string } | null;
}

export function SettingsView({
  settings,
  defaultFtuEmail,
  onUpdateSettings,
  onConnectGmail,
  onDisconnectGmail,
  onSyncImap,
  onClearAllEmails,
  onOpenInbox,
  isSyncing,
  gmailError,
  imapError,
  syncSuccess,
}: SettingsViewProps) {
  const [gmailQuery, setGmailQuery] = useState('in:inbox');
  const [imapPass, setImapPass] = useState('');
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [bridgeCheck, setBridgeCheck] = useState<{ ok: boolean; message: string } | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const gisLoaded = typeof window !== 'undefined' ? isGisReady() : false;
  const cleanedClientId = settings.googleClientId.trim();
  const isClientIdFormatValid = cleanedClientId.endsWith('.apps.googleusercontent.com');
  const imapEmailValue = settings.imapEmail || defaultFtuEmail;

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const handleCopyOrigin = async () => {
    await navigator.clipboard.writeText(currentOrigin);
    setCopiedOrigin(true);
    setTimeout(() => setCopiedOrigin(false), 1800);
  };

  const handleCheckBridge = async () => {
    setCheckingBridge(true);
    try {
      const res = await checkImapBridgeHealth(settings.imapBridgeUrl);
      setBridgeCheck(res);
    } finally {
      setCheckingBridge(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* 1. AI Engine */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">1. Bộ não AI (Multi-Agent LLM Engine)</h2>
            <p className="text-xs text-slate-500">
              API Key được lưu cục bộ trên trình duyệt và gọi trực tiếp tới Gemini / OpenAI khi chạy trên GitHub Pages.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            {
              id: 'local',
              title: 'Local FTU Engine',
              desc: 'Chạy ngay lập tức không cần API Key (NLP tiếng Việt + Rule Multi-Agent)',
            },
            {
              id: 'gemini',
              title: 'Google Gemini API',
              desc: 'Phân tích sâu, tự sinh Sub-Agent & soạn văn bản bằng Gemini 2.5 Flash',
            },
            {
              id: 'openai',
              title: 'OpenAI / Compatible',
              desc: 'Dùng GPT-4o-mini, OpenRouter, Groq hoặc Ollama local endpoint',
            },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update('aiProvider', opt.id as AppSettings['aiProvider'])}
              className={`rounded-xl border p-3.5 text-left transition ${
                settings.aiProvider === opt.id
                  ? 'border-rose-600 bg-rose-50/60 ring-2 ring-rose-100'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="text-sm font-bold text-slate-900">{opt.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{opt.desc}</p>
            </button>
          ))}
        </div>

        {settings.aiProvider === 'gemini' && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 border border-slate-200">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Gemini API Key</label>
              <input
                type="password"
                placeholder="AIzaSy..."
                value={settings.geminiApiKey}
                onChange={(e) => update('geminiApiKey', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Model</label>
              <input
                type="text"
                value={settings.geminiModel}
                onChange={(e) => update('geminiModel', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
          </div>
        )}

        {settings.aiProvider === 'openai' && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3 border border-slate-200">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">API Key</label>
              <input
                type="password"
                placeholder="sk-..."
                value={settings.openaiApiKey}
                onChange={(e) => update('openaiApiKey', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Base URL</label>
              <input
                type="text"
                value={settings.openaiBaseUrl}
                onChange={(e) => update('openaiBaseUrl', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Model</label>
              <input
                type="text"
                value={settings.openaiModel}
                onChange={(e) => update('openaiModel', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
          </div>
        )}
      </section>

      {/* 2. FTU Gmail OAuth (Works directly on GitHub Pages) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                2. Kết nối Email FTU (@ftu.edu.vn) qua Gmail OAuth 2.0
              </h2>
              <p className="text-xs text-slate-500">
                Email FTU chạy trên Google Workspace — hỗ trợ đọc hộp thư trực tiếp từ GitHub Pages không cần server.
              </p>
            </div>
          </div>
          {settings.gmailConnectedEmail && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {settings.gmailConnectedEmail}
            </span>
          )}
        </div>

        {/* Live Diagnostics Strip */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-blue-900">
              Origin hiện tại bắt buộc phải khai báo trong Google Cloud (Authorized JavaScript origins):
            </span>
            <button
              type="button"
              onClick={handleCopyOrigin}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-50"
            >
              {copiedOrigin ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
              {copiedOrigin ? 'Đã copy Origin' : `Copy: ${currentOrigin}`}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`rounded-md px-2 py-0.5 font-semibold ${
                gisLoaded ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
              }`}
            >
              Google Sign-In SDK: {gisLoaded ? 'Đã sẵn sàng ✓' : 'Đang tải / Chưa sẵn sàng'}
            </span>
            <span
              className={`rounded-md px-2 py-0.5 font-semibold ${
                !cleanedClientId
                  ? 'bg-slate-200 text-slate-700'
                  : isClientIdFormatValid
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              Client ID:{' '}
              {!cleanedClientId
                ? 'Chưa nhập'
                : isClientIdFormatValid
                ? 'Đúng định dạng ✓'
                : 'Sai định dạng (phải kết thúc bằng .apps.googleusercontent.com)'}
            </span>
            {currentOrigin.includes('127.0.0.1') && (
              <span className="rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                Lưu ý: Google Cloud phân biệt 127.0.0.1 và localhost — hãy thêm cả {currentOrigin}!
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Google OAuth Client ID (Web Application)
            </label>
            <input
              type="text"
              placeholder="xxxxxxxxxxxx.apps.googleusercontent.com"
              value={settings.googleClientId}
              onChange={(e) => update('googleClientId', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Bộ lọc tải Email (Gmail Query)</label>
            <input
              type="text"
              value={gmailQuery}
              onChange={(e) => setGmailQuery(e.target.value)}
              placeholder="VD: in:inbox (hoặc để trống để lấy tất cả)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(settings.gmailIncludeCompose)}
            onChange={(e) => update('gmailIncludeCompose', e.target.checked)}
            className="h-4 w-4 accent-blue-600"
          />
          <span>
            Xin thêm quyền <code>gmail.compose</code> (để bấm nút "Lưu vào Gmail Drafts"; tắt đi nếu tài khoản FTU chỉ cho phép quyền đọc)
          </span>
        </label>

        {gmailError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span className="leading-relaxed">{gmailError}</span>
          </div>
        )}

        {syncSuccess?.source === 'gmail' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{syncSuccess.message}</span>
            </div>
            <button
              type="button"
              onClick={onOpenInbox}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Mở Hộp thư xem ngay <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => onConnectGmail(gmailQuery)}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing
              ? 'Đang kết nối & tải Gmail...'
              : settings.gmailConnectedEmail
              ? 'Đồng bộ lại hộp thư Gmail FTU'
              : 'Đăng nhập & Đồng bộ Gmail FTU'}
          </button>
          {settings.gmailConnectedEmail && (
            <button
              type="button"
              onClick={onDisconnectGmail}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Unplug className="h-3.5 w-3.5" /> Ngắt kết nối / Đổi tài khoản
            </button>
          )}
        </div>

        <details className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold text-slate-800">
            Checklist khắc phục nhanh khi không vào được Gmail FTU qua OAuth
          </summary>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 leading-relaxed">
            <li>
              <strong>Bật Gmail API:</strong> Google Cloud Console → <em>APIs & Services → Library</em> → tìm <strong>Gmail API</strong> → <strong>Enable</strong>.
            </li>
            <li>
              <strong>Thêm đúng Origin (không có đường dẫn phía sau):</strong> Trong <em>Credentials → OAuth 2.0 Client IDs → Authorized JavaScript origins</em>, dán đúng: <code>{currentOrigin}</code> (không thêm <code>/ftu-email-agent/</code>).
            </li>
            <li>
              <strong>Thêm Test Users:</strong> Trong <em>OAuth consent screen → Audience / Test users</em>, thêm đúng địa chỉ email <code>@ftu.edu.vn</code> của bạn.
            </li>
            <li>
              <strong>Nếu quản trị viên FTU chặn ứng dụng bên thứ 3 (lỗi <code>admin_policy_enforced</code>):</strong> Đây là chính sách khóa OAuth của trường. Bạn hãy dùng <strong>Mục 3 (Cầu nối Python IMAP)</strong> hoặc nút <strong>Nhập Email / .EML</strong> ở góc trên bên phải.
            </li>
          </ol>
        </details>
      </section>

      {/* 3. Optional Local Python IMAP Bridge */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                3. Cầu nối Python IMAP Local (Không cần Google Cloud OAuth)
              </h2>
              <p className="text-xs text-slate-500">
                Chạy trực tiếp bằng Python sẵn có (không cần cài thêm thư viện): <code>python backend/imap_bridge.py</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCheckBridge}
            disabled={checkingBridge}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Stethoscope className="h-3.5 w-3.5" />
            {checkingBridge ? 'Đang kiểm tra...' : 'Kiểm tra Bridge'}
          </button>
        </div>

        {bridgeCheck && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              bridgeCheck.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            {bridgeCheck.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            )}
            <span>{bridgeCheck.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Bridge URL</label>
            <input
              type="text"
              value={settings.imapBridgeUrl}
              onChange={(e) => update('imapBridgeUrl', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email FTU (@ftu.edu.vn)</label>
            <input
              type="email"
              value={imapEmailValue}
              onChange={(e) => update('imapEmail', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Gmail App Password (16 ký tự)</label>
            <input
              type="password"
              placeholder="xxxx xxxx xxxx xxxx"
              value={imapPass}
              onChange={(e) => setImapPass(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
            />
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          Lưu ý: Phải dùng <strong>App Password (Mật khẩu ứng dụng 16 ký tự)</strong> tạo tại{' '}
          <code>myaccount.google.com/apppasswords</code> (sau khi bật Xác minh 2 bước), <strong>không dùng mật khẩu đăng nhập thường</strong>. Hệ thống tự động loại bỏ khoảng trắng nếu bạn dán nguyên chuỗi 16 ký tự.
        </p>

        {imapError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span className="leading-relaxed">{imapError}</span>
          </div>
        )}

        {syncSuccess?.source === 'imap' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{syncSuccess.message}</span>
            </div>
            <button
              type="button"
              onClick={onOpenInbox}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Mở Hộp thư xem ngay <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={isSyncing || !imapPass.trim()}
          onClick={() => onSyncImap(imapEmailValue, imapPass)}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <KeyRound className="h-3.5 w-3.5" />
          {isSyncing ? 'Đang tải email qua IMAP...' : 'Tải Email từ IMAP Bridge'}
        </button>
      </section>

      {/* 4. Guardrails & Reset */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">4. Cơ chế An toàn & Quản lý Hộp thư</h2>
            <p className="text-xs text-slate-500">Kiểm soát mức độ tự chủ của các Sub-Agent khi xử lý email FTU.</p>
          </div>
        </div>

        <div className="space-y-3">
          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-3.5 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-slate-900">Tự động sinh và chạy các Sub-Agent không nhạy cảm</div>
              <div className="text-xs text-slate-500">
                Policy Agent, Deadline Scheduler (.ics), Academic Outline Agent chạy tự động ngay sau khi phân tích email.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoSpawnAgents}
              onChange={(e) => update('autoSpawnAgents', e.target.checked)}
              className="h-5 w-5 accent-rose-700"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Bắt buộc phê duyệt người dùng (HITL) với mọi dữ liệu cá nhân
              </div>
              <div className="text-xs text-slate-600">
                Tạm dừng ngay khi phát hiện MSSV, CCCD, SĐT, STK ngân hàng, GPA hoặc tác vụ gửi email ra ngoài.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.strictPiiApproval}
              onChange={(e) => update('strictPiiApproval', e.target.checked)}
              className="h-5 w-5 accent-rose-700"
            />
          </label>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClearAllEmails}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Xóa danh sách Email lưu cục bộ (tải lại từ đầu)
          </button>
        </div>
      </section>
    </div>
  );
}
