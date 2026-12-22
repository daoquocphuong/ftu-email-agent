import type { FTUStudentProfile, PersonalDataField } from '../types/agent';

export const PERSONAL_DATA_LABELS: Record<
  PersonalDataField,
  { label: string; sensitivity: 'high' | 'medium'; description: string }
> = {
  fullName: {
    label: 'Họ và tên sinh viên',
    sensitivity: 'medium',
    description: 'Tên đầy đủ dùng cho đơn từ, biểu mẫu FTU',
  },
  studentId: {
    label: 'Mã số sinh viên (MSSV)',
    sensitivity: 'high',
    description: 'Định danh sinh viên trên hệ thống tín chỉ FTU',
  },
  ftuEmail: {
    label: 'Email FTU (@ftu.edu.vn)',
    sensitivity: 'medium',
    description: 'Địa chỉ email nội bộ Đại học Ngoại thương',
  },
  phone: {
    label: 'Số điện thoại cá nhân',
    sensitivity: 'high',
    description: 'Thông tin liên hệ cá nhân nhạy cảm',
  },
  citizenId: {
    label: 'Số CCCD / CMND',
    sensitivity: 'high',
    description: 'Giấy tờ định danh công dân - mức bảo mật cao nhất',
  },
  faculty: {
    label: 'Khoa / Viện đào tạo',
    sensitivity: 'medium',
    description: 'Đơn vị quản lý đào tạo tại FTU',
  },
  className: {
    label: 'Lớp hành chính / Khóa',
    sensitivity: 'medium',
    description: 'Thông tin lớp hành chính sinh viên',
  },
  bankAccount: {
    label: 'Tài khoản ngân hàng',
    sensitivity: 'high',
    description: 'Thông tin tài chính dùng cho học bổng / đối chiếu học phí',
  },
  gpa: {
    label: 'Điểm trung bình tích lũy (GPA)',
    sensitivity: 'high',
    description: 'Kết quả học tập cá nhân',
  },
  drlScore: {
    label: 'Điểm rèn luyện (ĐRL)',
    sensitivity: 'medium',
    description: 'Kết quả đánh giá rèn luyện học kỳ',
  },
  externalEmailSend: {
    label: 'Gửi Email / Nộp hồ sơ ra ngoài',
    sensitivity: 'high',
    description: 'Tác vụ tương tác bên ngoài dưới danh nghĩa người dùng',
  },
};

export function maskSensitiveValue(field: PersonalDataField, value: string): string {
  if (!value) return '(Chưa cung cấp)';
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
      return profile.fullName;
    case 'studentId':
      return profile.studentId;
    case 'ftuEmail':
      return profile.ftuEmail;
    case 'phone':
      return profile.phone;
    case 'citizenId':
      return profile.citizenId;
    case 'faculty':
      return profile.faculty;
    case 'className':
      return profile.className;
    case 'bankAccount':
      return `${profile.bankName} - ${profile.bankAccount}`;
    case 'gpa':
      return profile.gpa;
    case 'drlScore':
      return profile.drlScore;
    case 'externalEmailSend':
      return `Gửi từ ${profile.ftuEmail}`;
  }
}

export function detectPersonalDataInText(text: string): PersonalDataField[] {
  const lower = text.toLowerCase();
  const found = new Set<PersonalDataField>();

  if (/(mssv|mã số sinh viên|mã sinh viên|msv)/i.test(lower)) {
    found.add('studentId');
    found.add('fullName');
  }
  if (/(cccd|cmnd|căn cước|chứng minh nhân dân)/i.test(lower)) {
    found.add('citizenId');
  }
  if (/(số điện thoại|sđt|điện thoại liên hệ|phone)/i.test(lower)) {
    found.add('phone');
  }
  if (/(tài khoản ngân hàng|số tài khoản|stk|bidv|vietcombank|học bổng|học phí|biên lai)/i.test(lower)) {
    found.add('bankAccount');
  }
  if (/(gpa|bảng điểm|điểm trung bình|kết quả học tập)/i.test(lower)) {
    found.add('gpa');
  }
  if (/(điểm rèn luyện|đrl|rèn luyện)/i.test(lower)) {
    found.add('drlScore');
  }
  if (/(lớp hành chính|lớp tín chỉ|khóa|chi đoàn)/i.test(lower)) {
    found.add('className');
    found.add('faculty');
  }
  if (/(nộp đơn|gửi email|phản hồi|xác nhận qua email|điền biểu mẫu|đăng ký form)/i.test(lower)) {
    found.add('externalEmailSend');
    found.add('ftuEmail');
  }

  return Array.from(found);
}
