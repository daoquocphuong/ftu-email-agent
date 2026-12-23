import type { FTUStudentProfile, PersonalDataField } from '../types/agent';

export const PERSONAL_DATA_LABELS: Record<
  PersonalDataField,
  { label: string; sensitivity: 'high' | 'medium'; description: string; isAction?: boolean; placeholder: string }
> = {
  fullName: {
    label: 'Họ và tên',
    sensitivity: 'medium',
    description: 'Tên đầy đủ dùng cho đơn từ, biểu mẫu hoặc chữ ký email',
    placeholder: 'Nhập họ và tên của bạn...',
  },
  studentId: {
    label: 'Mã số sinh viên / Mã cán bộ',
    sensitivity: 'high',
    description: 'Định danh trên hệ thống FTU',
    placeholder: 'Nhập MSSV / Mã định danh...',
  },
  ftuEmail: {
    label: 'Email FTU (@ftu.edu.vn)',
    sensitivity: 'medium',
    description: 'Địa chỉ email liên hệ',
    placeholder: 'VD: tenban@ftu.edu.vn',
  },
  phone: {
    label: 'Số điện thoại cá nhân',
    sensitivity: 'high',
    description: 'Số điện thoại liên hệ cá nhân',
    placeholder: 'VD: 09xxxxxxxx',
  },
  citizenId: {
    label: 'Số CCCD / CMND',
    sensitivity: 'high',
    description: 'Giấy tờ định danh công dân - mức bảo mật cao nhất',
    placeholder: 'Nhập 12 số CCCD...',
  },
  faculty: {
    label: 'Khoa / Viện / Đơn vị',
    sensitivity: 'medium',
    description: 'Khoa / Viện hoặc phòng ban công tác/học tập',
    placeholder: 'VD: Khoa Kinh tế Quốc tế',
  },
  className: {
    label: 'Lớp hành chính / Khóa',
    sensitivity: 'medium',
    description: 'Thông tin lớp hành chính',
    placeholder: 'VD: Anh 01 - K62',
  },
  bankAccount: {
    label: 'Tài khoản ngân hàng',
    sensitivity: 'high',
    description: 'Thông tin tài chính (học bổng / hoàn học phí / thanh toán)',
    placeholder: 'VD: Vietcombank - 0123456789',
  },
  gpa: {
    label: 'Điểm trung bình tích lũy (GPA)',
    sensitivity: 'high',
    description: 'Kết quả học tập cá nhân',
    placeholder: 'VD: 3.65 / 4.00',
  },
  drlScore: {
    label: 'Điểm rèn luyện (ĐRL)',
    sensitivity: 'medium',
    description: 'Kết quả đánh giá rèn luyện',
    placeholder: 'VD: 90 / 100',
  },
  externalEmailSend: {
    label: 'Tác vụ gửi Email / Nộp biểu mẫu ra ngoài',
    sensitivity: 'high',
    description: 'Hành động tương tác ra bên ngoài dưới danh nghĩa người dùng',
    isAction: true,
    placeholder: '',
  },
};

export const SECRET_PII_FIELDS = new Set<PersonalDataField>(['citizenId', 'bankAccount', 'phone']);

export function isEditablePersonalField(field: PersonalDataField): boolean {
  return !PERSONAL_DATA_LABELS[field]?.isAction;
}

export function maskSensitiveValue(field: PersonalDataField, value: string): string {
  if (!value) return '';
  if (field === 'citizenId') {
    return value.length > 4 ? `${'*'.repeat(value.length - 4)}${value.slice(-4)}` : '****';
  }
  if (field === 'bankAccount') {
    return value.length > 4 ? `•••• •••• ${value.slice(-4)}` : '••••';
  }
  if (field === 'phone') {
    return value.length > 4 ? `${value.slice(0, 3)}****${value.slice(-3)}` : '****';
  }
  return value;
}

export function getProfileValue(profile: FTUStudentProfile, field: PersonalDataField): string {
  switch (field) {
    case 'fullName':
      return profile.fullName || '';
    case 'studentId':
      return profile.studentId || '';
    case 'ftuEmail':
      return profile.ftuEmail || '';
    case 'phone':
      return profile.phone || '';
    case 'citizenId':
      return profile.citizenId || '';
    case 'faculty':
      return profile.faculty || '';
    case 'className':
      return profile.className || '';
    case 'bankAccount': {
      const parts = [profile.bankName?.trim(), profile.bankAccount?.trim()].filter(Boolean);
      return parts.join(' - ');
    }
    case 'gpa':
      return profile.gpa || '';
    case 'drlScore':
      return profile.drlScore || '';
    case 'externalEmailSend':
      return profile.ftuEmail ? `Thực hiện dưới danh nghĩa ${profile.ftuEmail}` : 'Thực hiện dưới danh nghĩa người dùng';
  }
}

export function applyEditedFieldsToProfile(
  profile: FTUStudentProfile,
  edited: Record<string, string>
): FTUStudentProfile {
  const next = { ...profile };
  if (typeof edited.fullName === 'string' && edited.fullName.trim()) next.fullName = edited.fullName.trim();
  if (typeof edited.studentId === 'string' && edited.studentId.trim()) next.studentId = edited.studentId.trim();
  if (typeof edited.ftuEmail === 'string' && edited.ftuEmail.trim()) next.ftuEmail = edited.ftuEmail.trim();
  if (typeof edited.phone === 'string' && edited.phone.trim()) next.phone = edited.phone.trim();
  if (typeof edited.citizenId === 'string' && edited.citizenId.trim()) next.citizenId = edited.citizenId.trim();
  if (typeof edited.faculty === 'string' && edited.faculty.trim()) next.faculty = edited.faculty.trim();
  if (typeof edited.className === 'string' && edited.className.trim()) next.className = edited.className.trim();
  if (typeof edited.gpa === 'string' && edited.gpa.trim()) next.gpa = edited.gpa.trim();
  if (typeof edited.drlScore === 'string' && edited.drlScore.trim()) next.drlScore = edited.drlScore.trim();
  if (typeof edited.bankAccount === 'string' && edited.bankAccount.trim()) {
    const raw = edited.bankAccount.trim();
    const dashIdx = raw.indexOf(' - ');
    if (dashIdx > 0) {
      next.bankName = raw.slice(0, dashIdx).trim();
      next.bankAccount = raw.slice(dashIdx + 3).trim();
    } else {
      next.bankAccount = raw;
    }
  }
  return next;
}

/**
 * Accurate Vietnamese PII detector (avoids false positives like "khóa cổng", "không phản hồi").
 */
export function detectPersonalDataInText(text: string): PersonalDataField[] {
  // Strip common no-reply footers so they don't trigger false positives
  const cleaned = text
    .replace(/không\s+(cần\s+)?phản\s+hồi[^\n.]*/gi, '')
    .replace(/do\s+not\s+reply[^\n.]*/gi, '')
    .replace(/khóa\s+(cổng|hệ\s+thống|tài\s+khoản|học|tập\s+huấn|đào\s+tạo)/gi, '');

  const lower = cleaned.toLowerCase();
  const found = new Set<PersonalDataField>();

  if (/(họ\s+và\s+tên|họ\s+tên|tên\s+sinh\s+viên)/i.test(lower)) {
    found.add('fullName');
  }
  if (/(mssv|mã\s+số\s+sinh\s+viên|mã\s+sinh\s+viên|\bmsv\b|mã\s+cán\s+bộ)/i.test(lower)) {
    found.add('studentId');
    found.add('fullName');
  }
  if (/(cccd|cmnd|căn\s+cước\s+công\s+dân|chứng\s+minh\s+nhân\s+dân)/i.test(lower)) {
    found.add('citizenId');
  }
  if (/(số\s+điện\s+thoại|\bsđt\b|điện\s+thoại\s+liên\s+hệ|phone\s+number)/i.test(lower)) {
    found.add('phone');
  }
  if (/(tài\s+khoản\s+ngân\s+hàng|số\s+tài\s+khoản|\bstk\b|tài\s+khoản\s+nhận|biên\s+lai\s+chuyển\s+khoản)/i.test(lower)) {
    found.add('bankAccount');
  }
  if (/(bảng\s+điểm|\bgpa\b|điểm\s+trung\s+bình\s+tích\s+lũy)/i.test(lower)) {
    found.add('gpa');
  }
  if (/(điểm\s+rèn\s+luyện|\bđrl\b)/i.test(lower)) {
    found.add('drlScore');
  }
  if (/(lớp\s+hành\s+chính|lớp\s+tín\s+chỉ|chi\s+đoàn|sinh\s+viên\s+khóa\s+k?\d)/i.test(lower)) {
    found.add('className');
  }
  if (/(khoa\s*\/\s*viện|ghi\s+rõ\s+.*khoa|đơn\s+vị\s+đào\s+tạo)/i.test(lower)) {
    found.add('faculty');
  }
  if (/(gửi\s+email\s+(xác\s+nhận|phản\s+hồi|về|tới|đến)|nộp\s+đơn\s+qua\s+email|điền\s+(biểu\s+mẫu|form)|đăng\s+ký\s+qua\s+form)/i.test(lower)) {
    found.add('externalEmailSend');
    found.add('ftuEmail');
  }

  return Array.from(found);
}
