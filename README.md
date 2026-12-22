# Agent Email FTU

Bản thử dùng năm email giả lập. Giao diện hiển thị bảng việc, thư nguồn và bản nháp dựng sẵn cho năm Agent chuyên trách. Workflow GitHub Actions chạy mô hình thật trên nội dung thư giả lập.

## Mở giao diện

Chạy `python3 -m http.server 8000` ở thư mục dự án rồi mở http://localhost:8000. Chọn **Quét thư mẫu**, mở thư nguồn hoặc chọn **Chạy Agent mẫu**.

Để đưa giao diện lên GitHub Pages, đưa nội dung dự án lên nhánh mặc định. Vào **Settings → Pages**, chọn **Deploy from a branch**, chọn nhánh mặc định và thư mục **/ (root)**. Giao diện chỉ cần các tệp HTML, CSS, JavaScript và JSON trong thư mục gốc.

## Chạy mô hình trong GitHub Actions

1. Trong repository, vào **Settings → Secrets and variables → Actions → New repository secret**. Đặt tên `OPENAI_API_KEY`. Có thể đặt biến repository `OPENAI_MODEL` để đổi mô hình mặc định `gpt-4.1-mini`.
2. Vào **Actions → Chạy Agent AI mẫu → Run workflow**, chọn `mail-triage` để phân loại hoặc chọn một Agent chuyên trách. Workflow cần có trên nhánh mặc định.
3. Mở lần chạy và xem kết quả tại **Summary**. OpenAI API có thể phát sinh phí theo tài khoản API.

GitHub Pages và GitHub Actions là hai điểm chạy riêng. Nút trong trang web hiển thị bản nháp mẫu. Để dùng mô hình, khởi chạy trong tab Actions. Dự án dùng dữ liệu giả lập và chưa có kết nối email công vụ.
