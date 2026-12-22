import { MailPlus, Upload, X } from 'lucide-react';
import { useState } from 'react';

interface AddEmailModalProps {
  onAddManual: (input: { fromName: string; fromEmail: string; subject: string; body: string }) => void;
  onImportEml: (file: File) => Promise<void>;
  onClose: () => void;
}

export function AddEmailModal({ onAddManual, onImportEml, onClose }: AddEmailModalProps) {
  const [fromName, setFromName] = useState('Phòng Quản lý Đào tạo - FTU');
  const [fromEmail, setFromEmail] = useState('qldt@ftu.edu.vn');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [importing, setImporting] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !body.trim()) return;
    onAddManual({ fromName, fromEmail, subject, body });
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      await onImportEml(file);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-700 text-white">
              <MailPlus className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Nạp Email FTU để AI phân tích</h3>
              <p className="text-xs text-slate-500">Dán trực tiếp nội dung email hoặc tải lên tệp .EML từ Gmail</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Quick .EML upload */}
          <label className="flex cursor-pointer items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition hover:border-rose-400 hover:bg-rose-50/40">
            <Upload className="h-4 w-4 text-rose-700" />
            <span>{importing ? 'Đang đọc tệp .eml...' : 'Tải lên tệp .EML tải xuống từ Gmail FTU'}</span>
            <input type="file" accept=".eml,.txt" onChange={handleFileChange} className="hidden" />
          </label>

          <div className="relative flex items-center justify-center">
            <div className="h-px w-full bg-slate-200" />
            <span className="absolute bg-white px-3 text-xs font-medium text-slate-400">HOẶC DÁN NỘI DUNG</span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Tên người gửi / Phòng ban</label>
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email người gửi</label>
                <input
                  type="email"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tiêu đề Email *</label>
              <input
                type="text"
                required
                placeholder="VD: Thông báo nộp đơn phúc khảo thi cuối kỳ HK1..."
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nội dung Email *</label>
              <textarea
                required
                rows={5}
                placeholder="Dán toàn bộ nội dung email FTU tại đây (bao gồm deadline, yêu cầu MSSV/CCCD nếu có)..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-700 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-800"
              >
                Thêm & Phân tích ngay
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
