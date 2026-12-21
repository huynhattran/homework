# Firebase Cloud Functions — EduQuiz Pro

Đây là backend nền tảng để thay thế các thao tác cấp tài khoản chạy trực tiếp trên trình duyệt. Backend dùng Firebase Admin SDK; mọi quyền được kiểm tra ở máy chủ. Không có service-account JSON trong repository.

## Functions

- `health` — GET, kiểm tra kết nối Firestore.
- `usernameToEmail` — POST JSON `{"username":"..." }`, trả về email nội bộ xác định từ username; không kiểm tra tài khoản có tồn tại.
- `createManagedUser` — POST JSON, yêu cầu Firebase ID token trong header Bearer. Admin chỉ tạo giáo viên; giáo viên chỉ tạo học sinh thuộc lớp do chính giáo viên sở hữu.

Schema hồ sơ mới ghi cả `name` và `fullName` để tương thích hai phiên bản giao diện/backend đã tồn tại. Email nội bộ thống nhất với frontend hiện tại: `username@accounts.eduquiz.local`. Mật khẩu mới tối thiểu 8 ký tự.

## Triển khai

**Điều kiện quan trọng:** Firebase Cloud Functions yêu cầu project dùng gói Blaze có liên kết Cloud Billing. Đây là gói trả theo mức sử dụng; có hạn mức miễn phí nhưng vẫn có thể phát sinh phí khi vượt hạn mức hoặc từ tài nguyên triển khai. Trước khi bật billing, cần có người lớn/chủ tài khoản dự án xem xét, đặt ngân sách và giới hạn chi tiêu. Không bật billing chỉ để thử nếu chưa hiểu các khoản phí.

1. Kiểm tra Firestore database region trong Firebase Console. Mặc định code dùng `us-central1`; nếu Firestore ở region khác, sửa `REGION` trong `functions/index.js` trước khi deploy để giảm độ trễ và tránh đặt function sai vùng.
2. Cài Firebase CLI và đăng nhập bằng tài khoản có quyền triển khai project.
3. Từ thư mục gốc repository, chạy:
   ```bash
   firebase use eduquiz-bef6d
   cd functions
   npm install
   npm test
   cd ..
   firebase deploy --only functions
   ```
4. Không tạo hoặc commit service-account JSON. Firebase CLI sử dụng thông tin xác thực của người triển khai; runtime Functions dùng service identity của Google.
5. Sau deploy, kiểm tra URL Functions hiển thị trong Firebase Console/CLI. Chỉ sau khi xác nhận endpoint hoạt động mới nối form trong frontend sang API.

## Bảo mật và giới hạn hiện tại

- Firestore Rules vẫn deny-by-default; Admin SDK bypass Rules, do đó mọi endpoint bắt buộc tự kiểm tra ID token, trạng thái tài khoản, vai trò và quyền sở hữu lớp.
- Endpoint tạo tài khoản hiện kiểm tra role, lớp và username reservation; chưa có rate limiting theo người dùng/IP, Firebase App Check, luồng đổi mật khẩu bắt buộc, hoặc kiểm thử tích hợp Emulator.
- Chỉ cho phép origin GitHub Pages của repository và localhost phục vụ kiểm thử; nếu dùng domain riêng, thêm origin chính xác vào allowlist.
- Chức năng tạo tài khoản trên frontend hiện tại CHƯA được nối sang các endpoint này. Không gỡ các luồng cũ hoặc bật tính năng mới trước khi deploy backend và hoàn tất tích hợp frontend.
- Đây chưa phải backend hoàn chỉnh cho quản lý lớp, đề thi, đáp án, nộp bài, chấm điểm và tài liệu. Không mở quyền Firestore công khai để làm giao diện hoạt động.
