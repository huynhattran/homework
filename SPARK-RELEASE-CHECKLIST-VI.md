# Checklist phát hành Spark-only

Ngày rà soát: 21/12/2026

Tài liệu này phân biệt rõ phần triển khai đã kiểm thử và các thao tác còn cần chủ dự án xác nhận. CI xanh không đồng nghĩa website đã được phát hành.

## Giới hạn cố định

- Hosting tĩnh GitHub Pages; Firebase Authentication và Cloud Firestore trên gói Spark.
- Không bật Blaze/Cloud Billing, không triển khai Cloud Functions hoặc Firebase Storage.
- Không đưa mật khẩu, private key, service-account JSON hoặc token quản trị vào repository/frontend.
- Bài làm và điểm do trình duyệt tính chỉ là luyện tập; answer key gửi tới trình duyệt không thể được coi là bí mật.

## Đã hoàn thành trên nhánh PR #6

- Luồng Firebase Auth + Firestore client Spark đã bật; holding mode đã tắt.
- Hồ sơ người dùng/role/status do chủ dự án cấp thủ công; client không được tạo, sửa hoặc xóa hồ sơ.
- Candidate Rules tách riêng tại `firestore.spark.rules`; `firebase.json` trỏ emulator/deploy config tới file candidate. Production `firestore.rules` không bị thay thế trong PR này.
- Admin chỉ đọc; giáo viên chỉ truy cập lớp/dữ liệu thuộc UID của mình; học sinh chỉ truy cập lớp được gán.
- Đã nối luồng Spark cho lớp, danh sách học sinh, đề luyện tập, câu hỏi, answer key luyện tập, bài nộp và tài liệu chỉ đọc.
- Giáo viên tạo đề mới theo giai đoạn; câu hỏi công khai không chứa trường đáp án; answer key tách riêng. Đề đã xuất bản không cho sửa/xóa từ UI.
- Học sinh làm và nộp bài luyện tập; dữ liệu điểm do client chấm không được xem là kết quả thi chính thức.
- Không dùng Storage upload; không có chức năng tự cấp role/tài khoản từ frontend.
- Đăng nhập bị từ chối nếu hồ sơ thiếu, sai role hoặc không active; phiên Firebase Auth được đăng xuất khi xác thực role thất bại.
- Có kiểm thử Auth + Firestore Emulator trên trình duyệt: tài khoản student đăng nhập nhầm màn hình Admin bị từ chối/đăng xuất; tài khoản Admin active đăng nhập thành công.

## Kết quả CI mới nhất



Run #604 đã thành công toàn bộ trên commit `003645b801b43c1aa0d77244572d8158982f7393`:
- Dependency audit, unit tests.
- Firestore Rules Emulator và Spark candidate Rules Emulator.
- Firebase Functions integration tests (không triển khai Functions).
- Inline JavaScript syntax guard.
- Playwright browser smoke desktop/mobile.
- Firebase Auth + Firestore Emulator browser E2E.

## Rà soát bảo mật và giới hạn còn lại

- Rules không cho client ghi hồ sơ/role; không mở quyền đọc/ghi collection đại trà.
- Query học sinh bị giới hạn theo classId + teacherUid và trạng thái published/schemaVersion.
- Câu hỏi công khai không chứa đáp án; answer key riêng nhưng học sinh đúng lớp được phép đọc để tự chấm.
- Bài nộp do client tạo là dữ liệu luyện tập, không chống sửa điểm.
- Emulator E2E hiện kiểm tra luồng Admin login và từ chối role mismatch; chưa phải kiểm thử toàn bộ mọi thao tác teacher/student trên Firebase project thật.
- Chủ dự án đã xác nhận đã bật Email/Password, thêm GitHub Pages domain vào Authorized domains và tạo tài khoản thử nghiệm. Trợ lý chưa có quyền truy cập Firebase Console để xác minh độc lập.
- Cần chủ dự án xác nhận GitHub Settings → Pages dùng GitHub Actions; không thể suy ra cài đặt này từ mã nguồn.

## Trạng thái phát hành

**Phần triển khai và kiểm thử tự động của phần 2 đã hoàn tất trên nhánh thử nghiệm. Website chưa được phát hành.**

PR #6 vẫn là draft, chưa merge. Không tự động thay production Firestore Rules, không bật billing và không deploy Firebase. Trước khi phát hành công khai, chủ dự án cần xác nhận cấu hình Pages, kiểm thử tài khoản thật trên project Firebase và quyết định có hợp nhất PR hay không.

## Tài khoản và dữ liệu

- Chủ dự án cấp Auth user và hồ sơ `users/{uid}` tương ứng bằng Firebase Console.
- Không gửi mật khẩu, mã xác thực hoặc service-account key cho trợ lý.
- Không chuyển đổi đề legacy nếu chưa xác minh dữ liệu đáp án; chỉ dùng schemaVersion 2 trong Spark flow.
- Tài liệu lớp chỉ đọc metadata; không tải tệp qua Firebase Storage.
