import { CheckCircle2, Eye, EyeOff, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { useState } from 'react';
import type { FTUStudentProfile } from '../types/agent';

interface ProfileVaultViewProps {
  profile: FTUStudentProfile;
  onSave: (next: FTUStudentProfile) => void;
}

export function ProfileVaultView({ profile, onSave }: ProfileVaultViewProps) {
  const [form, setForm] = useState<FTUStudentProfile>(profile);
  const [showSecrets, setShowSecrets] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(form);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2500);
  };

  const update = (key: keyof FTUStudentProfile, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Hồ sơ Sinh viên FTU (Local Privacy Vault)</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Dữ liệu chỉ lưu <strong>100% cục bộ trên trình duyệt của bạn (localStorage)</strong>. Không có bất kỳ Sub-Agent nào được phép đọc hay chèn các thông tin này nếu chưa qua cổng <strong>Phê duyệt dữ liệu cá nhân (HITL)</strong>.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowSecrets((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
        >
          {showSecrets ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {showSecrets ? 'Ẩn CCCD & STK' : 'Hiện CCCD & STK'}
        </button>
      </div>

      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Họ và tên đầy đủ</label>
            <input
              type="text"
              placeholder="VD: Nguyễn Văn A"
              value={form.fullName}
              onChange={(e) => update('fullName', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Mã số sinh viên (MSSV)</label>
            <input
              type="text"
              placeholder="VD: 2311110001"
              value={form.studentId}
              onChange={(e) => update('studentId', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email FTU (@ftu.edu.vn)</label>
            <input
              type="email"
              placeholder="VD: tenban@ftu.edu.vn"
              value={form.ftuEmail}
              onChange={(e) => update('ftuEmail', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Số điện thoại liên hệ</label>
            <input
              type="text"
              placeholder="VD: 09xxxxxxxx"
              value={form.phone}
              onChange={(e) => update('phone', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Khoa / Viện đào tạo</label>
            <input
              type="text"
              placeholder="VD: Khoa Kinh tế Quốc tế"
              value={form.faculty}
              onChange={(e) => update('faculty', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Lớp hành chính / Khóa</label>
            <input
              type="text"
              placeholder="VD: Anh 01 - K62 - KTQT"
              value={form.className}
              onChange={(e) => update('className', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">GPA hiện tại</label>
            <input
              type="text"
              placeholder="VD: 3.70 / 4.00"
              value={form.gpa}
              onChange={(e) => update('gpa', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Điểm rèn luyện (ĐRL)</label>
            <input
              type="text"
              placeholder="VD: 90 / 100"
              value={form.drlScore}
              onChange={(e) => update('drlScore', e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
            />
          </div>
        </div>

        {/* High sensitivity zone */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
            <Lock className="h-4 w-4" />
            <span>Nhóm dữ liệu nhạy cảm cao (Luôn bị che & bắt buộc duyệt tay)</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Số CCCD</label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={form.citizenId}
                onChange={(e) => update('citizenId', e.target.value)}
                className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ngân hàng (BIDV / VCB...)</label>
              <input
                type="text"
                value={form.bankName}
                onChange={(e) => update('bankName', e.target.value)}
                className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Số tài khoản</label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={form.bankAccount}
                onChange={(e) => update('bankAccount', e.target.value)}
                className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div>
            {savedBanner && (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> Đã lưu hồ sơ cục bộ an toàn!
              </span>
            )}
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-800"
          >
            <UserCheck className="h-4 w-4" />
            Lưu Hồ sơ Sinh viên FTU
          </button>
        </div>
      </form>
    </div>
  );
}
