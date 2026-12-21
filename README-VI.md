# EduQuiz Pro

Repository hiện được chuẩn bị theo hướng **GitHub Pages (frontend tĩnh) + Firebase (Auth, Firestore và Cloud Functions)**. Netlify không còn là nền tảng triển khai mục tiêu. Ứng dụng chưa được phát hành production.

## Thành phần chính

- `index.html` ở thư mục gốc: frontend hiện tại và là file được workflow GitHub Pages đóng gói.
- `functions/`: Firebase Cloud Functions v2 dùng Firebase Admin SDK.
- `firestore.rules`: Rules đang deny-by-default ngoài quyền người dùng đọc hồ sơ của chính mình.
- `firebase.json`, `.firebaserc.example`: cấu hình Firebase mẫu; project ID mục tiêu là `eduquiz-bef6d`.
- `.github/workflows/deploy-pages.yml`: workflow triển khai frontend tĩnh khi PR triển khai được merge và GitHub Pages được cấu hình dùng GitHub Actions.
- `firebase-check.html`: trang chẩn đoán Firebase độc lập; không nằm trong gói GitHub Pages hiện tại.

## Trạng thái triển khai

Hai pull request đang được chuẩn bị theo thứ tự:

1. [PR #1 – GitHub Pages baseline](https://github.com/huynhattran/homework/pull/1): workflow Pages và tài liệu triển khai.
2. [PR #2 – Firebase Functions foundation](https://github.com/huynhattran/homework/pull/2): backend bảo mật, kiểm thử, adapters frontend và kế hoạch migration; PR này dựa trên nhánh PR #1.

Cả hai PR được giữ ở trạng thái draft. Không merge hoặc công bố website trước khi hoàn tất các chốt bảo mật trong tài liệu `PRODUCTION-READINESS-VI.md`.

## Backend hiện có

Các Cloud Functions nền tảng đã được viết và có unit tests:

- Cấp tài khoản giáo viên/học sinh với xác thực token, vai trò và quyền sở hữu lớp.
- Quản lý lớp, chuyển học sinh giữa các lớp do cùng giáo viên sở hữu.
- Liệt kê học sinh có cursor phân trang.
- Tạo đề với câu hỏi công khai tách khỏi answer key riêng.
- Liệt kê metadata đề/kết quả của giáo viên; API học sinh chỉ liệt kê đề đã xuất bản trong lớp được gán và kết quả của chính học sinh.
- Phân phối câu hỏi cho đúng học sinh/lớp, tạo phiên thi bằng đồng hồ máy chủ và chấm điểm ở backend; kết quả có nhãn phân biệt dữ liệu legacy với điểm đã xác minh bởi server.
- Công cụ migration quiz legacy chạy dry-run mặc định, backup bản gốc và tách câu hỏi công khai khỏi answer key; chưa chạy trên Firebase thật.
- Firestore composite indexes và Emulator tests xác nhận Rules hiện tại vẫn deny-by-default.

Backend **chưa được deploy**. Các frontend transport adapters mới chỉ là lớp gọi API, chưa nối đầy đủ vào màn hình; feature flags migration vẫn tắt. Giao diện cũ vẫn còn các luồng Firestore trực tiếp và schema quiz legacy.

## Kiểm thử

Từ thư mục gốc:

```bash
npm install --prefix functions
npm test --prefix functions
node scripts/check-inline-js.mjs
npm run test:rules --prefix functions
```

GitHub Actions tự chạy unit tests và kiểm tra cú pháp JavaScript frontend khi các file liên quan thay đổi.

## Các chốt bắt buộc trước production

- Hoàn thiện migration dữ liệu quiz/submission cũ; không để học sinh đọc được answer key hoặc dữ liệu đề legacy có đáp án nhúng.
- Nối toàn bộ màn hình frontend vào backend; loại bỏ các thao tác đặc quyền trực tiếp từ trình duyệt.
- Mở rộng Firebase Emulator integration tests cho Cloud Functions authorization, ma trận Admin/Teacher/Student và truy cập chéo lớp. Rules Emulator hiện tại chỉ kiểm tra chính sách deny-by-default.
- Hoàn thiện API kết quả, chính sách thi lại/công bố đáp án, và khóa sửa đề khi đã có lượt thi.
- Bổ sung App Check, rate limiting, logging an toàn và quy trình backup/restore.
- Xác minh Firestore region và cấu hình đúng Functions region.
- Chỉ sau khi các kiểm thử đạt mới thiết kế/triển khai Firestore Rules tối thiểu và thực hiện smoke test trên dữ liệu thử nghiệm.

Không nới Firestore Rules thành public read/write. Không commit service-account JSON, token, mật khẩu hoặc secrets.

## Firebase Cloud Functions và chi phí

Firebase Cloud Functions yêu cầu project đáp ứng điều kiện billing của Firebase/Google Cloud. Chủ dự án/người lớn chịu trách nhiệm cần tự xem xét chi phí, ngân sách và thiết lập trước khi triển khai. Không cần cung cấp thông tin thanh toán trong repository hoặc cuộc trò chuyện.

## Tài liệu chi tiết

- `PRODUCTION-READINESS-VI.md`
- `FRONTEND-MIGRATION-AUDIT-VI.md`
- `FIRESTORE-DATA-MIGRATION-PLAN-VI.md`
- `functions/README-VI.md`
