import type { AppSettings, EmailMessage, FTUStudentProfile } from '../types/agent';

export const DEFAULT_STUDENT_PROFILE: FTUStudentProfile = {
  fullName: 'Nguyễn Minh Anh',
  studentId: '2311110042',
  ftuEmail: 'k62.2311110042@ftu.edu.vn',
  phone: '0984123456',
  citizenId: '001205018294',
  faculty: 'Khoa Kinh tế Quốc tế',
  className: 'Anh 02 - K62 - KTQT',
  bankName: 'BIDV Chi nhánh Đông Đô',
  bankAccount: '12510001849203',
  gpa: '3.78 / 4.00',
  drlScore: '92 / 100 (Xuất sắc)',
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  aiProvider: 'local',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  googleClientId: '',
  gmailConnectedEmail: '',
  gmailIncludeCompose: false,
  imapBridgeUrl: 'http://127.0.0.1:8000',
  imapEmail: '',
  autoSpawnAgents: true,
  strictPiiApproval: true,
};

export const FTU_DEMO_EMAILS: EmailMessage[] = [
  {
    id: 'ftu-mail-01',
    source: 'demo',
    fromName: 'Phòng Công tác Chính trị & Sinh viên - FTU',
    fromEmail: 'ctctsv@ftu.edu.vn',
    toEmail: 'k62.2311110042@ftu.edu.vn',
    subject: '[KHẨN] Thông báo hoàn thiện hồ sơ xét Học bổng Khuyến khích học tập HK1 năm học 2026-2027',
    receivedAt: '2026-12-22T08:30:00+07:00',
    snippet: 'Sinh viên thuộc diện dự kiến nhận học bổng KKHT vui lòng kiểm tra điểm GPA, ĐRL và xác nhận thông tin tài khoản BIDV trước 17:00 ngày 25/12/2026...',
    body: `Kính gửi các bạn sinh viên Trường Đại học Ngoại thương,

Phòng Công tác Chính trị & Sinh viên thông báo danh sách dự kiến sinh viên đủ điều kiện xét cấp Học bổng Khuyến khích học tập (KKHT) Học kỳ 1 năm học 2026-2027.

Để hoàn tất thủ tục giải ngân học bổng, sinh viên cần thực hiện các công việc sau:
1. Kiểm tra lại kết quả học tập (GPA >= 3.60) và Điểm rèn luyện (ĐRL >= 80) trên cổng tín chỉ FTU.
2. Chuẩn bị bản scan/thông tin CCCD và xác nhận số tài khoản ngân hàng BIDV chính chủ.
3. Gửi email xác nhận về địa chỉ ctctsv@ftu.edu.vn theo cú pháp tiêu đề: [XAC NHAN HB KKHT] - [MSSV] - [Họ và tên], đính kèm đầy đủ thông tin: Họ và tên, MSSV, Lớp hành chính, Số CCCD, Số điện thoại liên hệ, Số tài khoản BIDV.

HẠN CHÓT (DEADLINE): Trước 17h00 ngày 25/12/2026. Sau thời hạn trên, sinh viên không phản hồi sẽ bị loại khỏi danh sách chi trả đợt 1.

Trân trọng,
Phòng Công tác Chính trị & Sinh viên
Trường Đại học Ngoại thương (FTU)`,
    attachments: ['Danh_sach_du_kien_HB_KKHT_HK1_2026.xlsx', 'Huong_dan_xac_nhan_STK_BIDV.pdf'],
    isUnread: true,
    status: 'unprocessed',
    subAgents: [],
  },
  {
    id: 'ftu-mail-02',
    source: 'demo',
    fromName: 'Phòng Quản lý Đào tạo - FTU',
    fromEmail: 'qldt@ftu.edu.vn',
    toEmail: 'k62.2311110042@ftu.edu.vn',
    subject: 'Thông báo đăng ký học phần bổ sung & nộp đơn xin mở lớp HK2 2026-2027',
    receivedAt: '2026-12-22T10:15:00+07:00',
    snippet: 'Cổng đăng ký tín chỉ đợt 2 mở từ ngày 24/12 đến 23h59 ngày 28/12/2026. Sinh viên cần đăng ký tối thiểu 14 tín chỉ và gửi đơn mở lớp nếu thiếu môn...',
    body: `Thân gửi sinh viên hệ Chính quy khóa K61, K62, K63,

Phòng Quản lý Đào tạo thông báo kế hoạch đăng ký học phần bổ sung Học kỳ 2 năm học 2026-2027:
- Thời gian mở cổng đăng ký tín chỉ: Từ 08h00 ngày 24/12/2026 đến 23h59 ngày 28/12/2026.
- Sinh viên cần đối chiếu khung chương trình đào tạo để tránh trùng lịch thi và đảm bảo tối thiểu 14 tín chỉ.
- Đối với các học phần chuyên ngành đã hết chỗ hoặc chưa mở lớp, sinh viên gửi đơn đề nghị mở lớp qua email qldt@ftu.edu.vn ghi rõ: Họ và tên, MSSV, Khoa/Viện, Lớp hành chính, Số điện thoại và Mã học phần đề nghị.

Hạn cuối tiếp nhận đơn xin mở lớp: 16h30 ngày 27/12/2026.

Trân trọng,
Phòng Quản lý Đào tạo - ĐH Ngoại thương`,
    attachments: ['Ke_hoach_dang_ky_tin_chi_HK2_2026_2027.pdf'],
    isUnread: true,
    status: 'unprocessed',
    subAgents: [],
  },
  {
    id: 'ftu-mail-03',
    source: 'demo',
    fromName: 'TS. Trần Thị Minh Hương (Khoa KTQT)',
    fromEmail: 'huongttm@ftu.edu.vn',
    toEmail: 'k62.2311110042@ftu.edu.vn',
    subject: 'Nhắc nộp Tiểu luận cuối kỳ môn Thương mại Quốc tế (KTE309) - Lớp Anh 02',
    receivedAt: '2026-12-21T16:40:00+07:00',
    snippet: 'Các nhóm lưu ý hoàn thiện bài tiểu luận về Hiệp định EVFTA và gửi bản PDF + báo cáo kiểm tra đạo văn Turnitin (<20%) trước 22h00 ngày 30/12/2026...',
    body: `Chào các em sinh viên lớp KTE309 - Anh 02,

Cô nhắc lịch nộp bài Tiểu luận cuối kỳ môn Thương mại Quốc tế như sau:
1. Chủ đề: Đánh giá tác động của Hiệp định EVFTA đến xuất khẩu nông sản/dệt may Việt Nam giai đoạn 2020-2026 và khuyến nghị cho doanh nghiệp.
2. Yêu cầu hình thức: Độ dài 12-15 trang A4, font Times New Roman 13, trích dẫn chuẩn APA 7th, tỷ lệ trùng lặp Turnitin dưới 20%.
3. Cách thức nộp bài:
   - Nộp file PDF lên FTU E-Learning.
   - Đồng thời gửi email xác nhận nộp bài về huongttm@ftu.edu.vn ghi rõ Họ tên, MSSV, Lớp và Tên đề tài.

Deadline nộp bài: 22h00 ngày 30/12/2026. Quá hạn hệ thống sẽ tự động khóa cổng nộp bài.

Chúc các em ôn thi tốt!
TS. Trần Thị Minh Hương`,
    attachments: ['Rubric_Cham_Tieu_Luan_KTE309.docx'],
    isUnread: true,
    status: 'unprocessed',
    subAgents: [],
  },
  {
    id: 'ftu-mail-04',
    source: 'demo',
    fromName: 'Viện Đào tạo Quốc tế & CLB FTU FinTech',
    fromEmail: 'events@ftu.edu.vn',
    toEmail: 'k62.2311110042@ftu.edu.vn',
    subject: 'Thư mời tham dự Workshop: Ứng dụng AI & Data Analytics trong Tài chính và Logistics',
    receivedAt: '2026-12-21T09:05:00+07:00',
    snippet: 'Workshop diễn ra lúc 14h00 ngày 29/12/2026 tại Hội trường D201 - FTU. Sinh viên tham dự được cộng 5 điểm rèn luyện mục hoạt động học thuật...',
    body: `Chào bạn,

Viện Đào tạo Quốc tế phối hợp cùng CLB FTU FinTech trân trọng kính mời sinh viên tham dự Workshop chuyên đề:
"Ứng dụng AI & Data Analytics trong Tài chính và Chuỗi cung ứng Logistics hiện đại"

- Thời gian: 14h00 - 16h30, Thứ Ba ngày 29/12/2026
- Địa điểm: Hội trường D201, Trường Đại học Ngoại thương (91 Chùa Láng, Hà Nội)
- Quyền lợi: Cộng 5 điểm rèn luyện (hoạt động NCKH/Học thuật) khi check-in đầy đủ.
- Không yêu cầu nộp hồ sơ trước, chỉ cần đến đúng giờ và quét mã QR tại hội trường.

Rất mong được đón tiếp các bạn!`,
    attachments: [],
    isUnread: false,
    status: 'unprocessed',
    subAgents: [],
  },
  {
    id: 'ftu-mail-05',
    source: 'demo',
    fromName: 'Phòng Tài chính - Kế toán FTU',
    fromEmail: 'tckt@ftu.edu.vn',
    toEmail: 'k62.2311110042@ftu.edu.vn',
    subject: 'Thông báo rà soát và đối chiếu công nợ học phí HK1 năm học 2026-2027',
    receivedAt: '2026-12-20T14:20:00+07:00',
    snippet: 'Sinh viên có chênh lệch học phí sau khi điều chỉnh tín chỉ vui lòng gửi biên lai và thông tin MSSV + tài khoản hoàn tiền trước 17h00 ngày 26/12/2026...',
    body: `Kính gửi sinh viên Trường Đại học Ngoại thương,

Phòng Tài chính - Kế toán tiến hành đợt đối chiếu công nợ học phí Học kỳ 1 năm học 2026-2027 trước kỳ thi kết thúc học phần.
Sinh viên cần:
1. Kiểm tra mục "Tài chính sinh viên" trên cổng thông tin FTU để xác nhận trạng thái đã hoàn thành học phí.
2. Nếu đã chuyển khoản nhưng hệ thống chưa gạch nợ hoặc có khoản dư học phí cần hoàn trả, gửi email đến tckt@ftu.edu.vn kèm: Họ tên, MSSV, Số điện thoại, Ảnh biên lai chuyển khoản và Số tài khoản ngân hàng nhận hoàn trả.

Thời hạn đối chiếu: Trước 17h00 ngày 26/12/2026. Sinh viên còn nợ học phí sau thời điểm này có thể bị ảnh hưởng danh sách dự thi cuối kỳ.

Trân trọng,
Phòng Tài chính - Kế toán FTU`,
    attachments: [],
    isUnread: true,
    status: 'unprocessed',
    subAgents: [],
  },
  {
    id: 'ftu-mail-06',
    source: 'demo',
    fromName: 'Bản tin FTU Weekly',
    fromEmail: 'newsletter@ftu.edu.vn',
    toEmail: 'k62.2311110042@ftu.edu.vn',
    subject: '[FTU Weekly #15] Điểm tin nổi bật tuần qua tại Đại học Ngoại thương',
    receivedAt: '2026-12-19T18:00:00+07:00',
    snippet: 'Tổng hợp tin tức: Đội tuyển FTU đạt giải Nhất cuộc thi Khởi nghiệp Quốc gia, Thư viện mở cửa xuyên cuối tuần phục vụ mùa thi...',
    body: `Xin chào các FTUers,

Cùng điểm qua những tin tức nổi bật trong tuần qua tại Trường Đại học Ngoại thương:
- Đội tuyển sinh viên FTU xuất sắc giành Giải Nhất cuộc thi Khởi nghiệp Quốc gia 2026.
- Thư viện Nhà A mở rộng thời gian phục vụ đến 21h00 các ngày trong tuần để hỗ trợ sinh viên ôn thi cuối kỳ.
- Triển lãm ảnh kỷ niệm ngày truyền thống sinh viên đang diễn ra tại sảnh Nhà B.

Đây là email bản tin tự động hàng tuần, sinh viên không cần phản hồi email này.

Thân ái,
Ban Truyền thông FTU`,
    attachments: [],
    isUnread: false,
    status: 'unprocessed',
    subAgents: [],
  },
];
