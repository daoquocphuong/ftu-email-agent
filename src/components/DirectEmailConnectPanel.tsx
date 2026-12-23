import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  KeyRound,
  Mail,
  MailPlus,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { checkImapBridgeHealth } from '../services/emailService';
import type { AppSettings } from '../types/agent';

interface DirectEmailConnectPanelProps {
  settings: AppSettings;
  defaultFtuEmail: string;
  isSyncing: boolean;
  gmailError: string | null;
  imapError: string | null;
  onUpdateSettings: (next: AppSettings) => void;
  onConnectGmail: (query: string) => Promise<number>;
  onSyncImap: (email: string, appPassword: string) => Promise<number>;
  onOpenManualModal: () => void;
}

export function DirectEmailConnectPanel({
  settings,
  defaultFtuEmail,
  isSyncing,
  gmailError,
  imapError,
  onUpdateSettings,
  onConnectGmail,
  onSyncImap,
  onOpenManualModal,
}: DirectEmailConnectPanelProps) {
  const [gmailQuery, setGmailQuery] = useState('in:inbox');
  const [imapPass, setImapPass] = useState('');
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const imapEmailValue = settings.imapEmail || defaultFtuEmail;

  useEffect(() => {
    let active = true;
    checkImapBridgeHealth(settings.imapBridgeUrl).then((res) => {
      if (active) setBridgeStatus(res);
    });
    return () => {
      active = false;
    };
  }, [settings.imapBridgeUrl]);

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const handleCopyOrigin = async () => {
    await navigator.clipboard.writeText(currentOrigin);
    setCopiedOrigin(true);
    setTimeout(() => setCopiedOrigin(false), 1800);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 py-2">
      <div className="rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 via-white to-indigo-50/70 p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
              <ShieldCheck className="h-3.5 w-3.5" /> Chế độ Email thật 100% (Không dùng dữ liệu mẫu)
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">
              Kết nối trực tiếp Hộp thư FTU của bạn để AI bắt đầu phân tích
            </h3>
            <p className="text-xs leading-relaxed text-slate-600 max-w-2xl">
              Chọn kết nối trực tiếp qua <strong>Gmail OAuth 2.0</strong> hoặc <strong>IMAP + App Password</strong>. Sau khi tải email thật về, bạn có thể nhấn <strong>Phân tích kỹ hơn (+ File đính kèm)</strong> để AI bóc tách PDF, Word, Excel và tự sinh Sub-Agent.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenManualModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <MailPlus className="h-4 w-4 text-rose-700" />
            Hoặc nạp tệp .EML / Dán Email
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Option A: IMAP Bridge Direct Connection */}
        <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                  <Server className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Cách 1: Kết nối trực tiếp qua IMAP (App Password)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Không bị Google Workspace FTU chặn OAuth • Tự tải cả file đính kèm
                  </p>
                </div>
              </div>
              {bridgeStatus && (
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    bridgeStatus.ok
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {bridgeStatus.ok ? 'Bridge sẵn sàng ✓' : 'Bridge chưa bật'}
                </span>
              )}
            </div>

            {bridgeStatus && !bridgeStatus.ok && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900 leading-relaxed">
                {bridgeStatus.message}
              </div>
            )}

            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email FTU (@ftu.edu.vn)</label>
                <input
                  type="email"
                  placeholder="tenban@ftu.edu.vn"
                  value={imapEmailValue}
                  onChange={(e) => update('imapEmail', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Gmail App Password (16 ký tự)
                </label>
                <input
                  type="password"
                  placeholder="xxxx xxxx xxxx xxxx (tạo tại myaccount.google.com/apppasswords)"
                  value={imapPass}
                  onChange={(e) => setImapPass(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-indigo-600 focus:outline-none"
                />
              </div>
            </div>

            {imapError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{imapError}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isSyncing || !imapEmailValue.trim() || !imapPass.trim()}
            onClick={() => onSyncImap(imapEmailValue, imapPass)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isSyncing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {isSyncing ? 'Đang tải hộp thư FTU...' : 'Kết nối & Tải Email trực tiếp (IMAP)'}
          </button>
        </div>

        {/* Option B: Gmail OAuth 2.0 Direct Connection */}
        <div className="rounded-2xl border border-blue-200 bg-white p-5 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Cách 2: Đăng nhập Gmail OAuth 2.0 (Chạy cả trên GitHub Pages)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Kết nối trực tiếp Gmail API không cần server local
                  </p>
                </div>
              </div>
              {settings.gmailConnectedEmail && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> Đã kết nối
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-900">
              <span>
                Origin cần thêm vào Google Cloud: <code className="font-bold">{currentOrigin}</code>
              </span>
              <button
                type="button"
                onClick={handleCopyOrigin}
                className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-50"
              >
                {copiedOrigin ? <Check className="h-3 w-3 text-emerald-600" /> : <ClipboardCopy className="h-3 w-3" />}
                {copiedOrigin ? 'Đã copy' : 'Copy'}
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Google OAuth Client ID (Web Application)
                </label>
                <input
                  type="text"
                  placeholder="xxxxxxxxxxxx.apps.googleusercontent.com"
                  value={settings.googleClientId}
                  onChange={(e) => update('googleClientId', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Bộ lọc Gmail Query</label>
                <input
                  type="text"
                  value={gmailQuery}
                  onChange={(e) => setGmailQuery(e.target.value)}
                  placeholder="in:inbox"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {gmailError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{gmailError}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isSyncing}
            onClick={() => onConnectGmail(gmailQuery)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Đang đăng nhập & tải Gmail...' : 'Đăng nhập & Tải Email Gmail OAuth'}
          </button>
        </div>
      </div>
    </div>
  );
}
