# FTU Email AI Agent — Hệ thống Multi-Agent Xử lý Email Đại học Ngoại thương

Ứng dụng Web AI Agent chuyên đọc email `@ftu.edu.vn`, phân tích tự động công việc & hạn chót (deadline), **tự sinh các Sub-Agent chuyên trách** để hoàn thành từng tác vụ con, và trang bị **Cổng Phê duyệt Dữ liệu Cá nhân (Human-in-the-Loop — HITL)** bảo vệ tuyệt đối thông tin nhạy cảm của sinh viên/giảng viên FTU.

## Tính năng chính

1. **Đọc & Nạp Email FTU linh hoạt (3 cách):**
   - **Gmail OAuth 2.0 trực tiếp trên trình duyệt** (Email `@ftu.edu.vn` chạy trên Google Workspace — hoạt động ngay trên GitHub Pages mà không cần server!).
   - **Nhập trực tiếp hoặc tải tệp `.EML`** tải xuống từ Gmail.
   - **Cầu nối Python IMAP Local (`backend/imap_bridge.py`)** dùng Google App Password.
   - Tích hợp sẵn **6 Email mẫu thực tế FTU** (Học bổng KKHT, Đăng ký tín chỉ QLĐT, Tiểu luận KTE309, Workshop +5 ĐRL, Đối chiếu học phí TCKT, Bản tin FTU Weekly) để trải nghiệm ngay.

2. **Phân tích Công việc & Trích xuất Deadline:**
   - Nhận diện email nào có công việc cần xử lý, email nào chỉ là bản tin thông tin.
   - Trích xuất chính xác mốc thời gian, đếm ngược deadline, phân loại mức độ ưu tiên (`KHẨN CẤP`, `Ưu tiên cao`, `Trung bình`, `Tham khảo`) và bóc tách các yêu cầu cụ thể.

3. **Tự động sinh & điều phối Sub-Agent (Multi-Agent Orchestration):**
   - `Policy & Checklist Agent`: Bóc tách quy định, tạo danh sách kiểm tra chi tiết.
   - `Deadline Scheduler Agent`: Xuất tệp lịch `.ics` (có cảnh báo trước 24h) để nhập thẳng vào Google Calendar / Apple Calendar / Outlook.
   - `Academic Outline Agent`: Lập đề cương bài tiểu luận / báo cáo theo chuẩn FTU.
   - `FTU Email Composer & Form Agent`: Soạn email phản hồi / xác nhận đúng văn phong FTU, hỗ trợ mở trực tiếp trên Gmail hoặc lưu vào Gmail Drafts.

4. **Cổng Phê duyệt Dữ liệu Cá nhân (HITL Guardrail):**
   - Tự động phát hiện các trường dữ liệu cá nhân (`MSSV`, `Họ tên`, `CCCD`, `SĐT`, `Số tài khoản ngân hàng`, `GPA`, `Điểm rèn luyện`, hành động gửi email ra ngoài).
   - **Tạm dừng Sub-Agent ngay lập tức** và đưa vào hàng đợi phê duyệt để người dùng xem (mặc định che giá trị nhạy cảm), chỉnh sửa và chọn **Phê duyệt** hoặc **Từ chối**.
   - Lưu đầy đủ **Nhật ký kiểm duyệt (Audit Log)** và lưu Hồ sơ sinh viên 100% cục bộ trên trình duyệt (`localStorage`).

---

## Chạy cục bộ (Local Development)

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:5173`.

### (Tùy chọn) Chạy cầu nối Python IMAP Local

```bash
cd backend
pip install -r requirements.txt
uvicorn imap_bridge:app --host 127.0.0.1 --port 8000 --reload
```

---

## Đẩy lên GitHub & Truy cập mọi lúc mọi nơi với GitHub Pages (`github/ftu-email-agent`)

Dự án đã tích hợp sẵn GitHub Actions tại `.github/workflows/deploy.yml` và cấu hình `vite.config.ts` (`base: './'`) để deploy tự động lên GitHub Pages.

1. Tạo repository mới trên GitHub có tên **`ftu-email-agent`**.
2. Chạy lệnh trong thư mục dự án:

```bash
git remote add origin https://github.com/<USERNAME_CUA_BAN>/ftu-email-agent.git
git branch -M main
git push -u origin main
```

3. Trên GitHub, vào **Settings → Pages → Build and deployment → Source** chọn **GitHub Actions**.
4. Sau ~1 phút, ứng dụng của bạn sẽ hoạt động trực tuyến tại:
   `https://<USERNAME_CUA_BAN>.github.io/ftu-email-agent/`

> **Bảo mật khi chạy trên GitHub Pages:** Toàn bộ API Key (Gemini / OpenAI) và Hồ sơ sinh viên FTU chỉ được lưu trong `localStorage` của trình duyệt người dùng, không bao giờ gửi qua máy chủ trung gian.
