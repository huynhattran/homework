# Bản đồ chuyển frontend sang Firebase Spark — trạng thái hiện tại

Ngày rà soát: 21/12/2026  
Nhánh: `work/spark-client-architecture`

## Trạng thái

Các luồng Firebase Auth và Firestore client đã được nối trong `index.html` trên PR #6:
- Đăng nhập admin/giáo viên/học sinh bằng Firebase Authentication và hồ sơ `users/{uid}`.
- Chỉ chấp nhận role đúng và status active; đăng nhập sai role sẽ đăng xuất phiên Auth.
- Giáo viên đọc/quản lý lớp thuộc UID của mình, đọc danh sách học sinh đã được gán, tạo đề luyện tập, xem bài nộp.
- Học sinh đọc lớp/đề được phân công, mở câu hỏi, đọc answer key luyện tập, nộp bài và xem lại kết quả.
- Tài liệu lớp chỉ đọc metadata; không dùng Firebase Storage.
- Không cho frontend tạo tài khoản hoặc sửa role/hồ sơ. Chủ dự án cấp hồ sơ qua Firebase Console.
- Các luồng server/Cloud Functions vẫn tắt.

## Ràng buộc truy vấn và Rules

| Dữ liệu | Ràng buộc |
|---|---|
| Lớp giáo viên | categories: ownerUid == Auth UID |
| Học sinh giáo viên | role == student, status == active, teacherUid == Auth UID, createdBy == Auth UID |
| Đề giáo viên | teacherUid == Auth UID |
| Đề học sinh | published == true, schemaVersion == 2, categoryId == profile.classId, teacherUid == profile.teacherUid |
| Câu hỏi và answer key | Chỉ đề đã xuất bản và đúng lớp được phân công |
| Bài nộp học sinh | studentUid == Auth UID |
| Bài nộp giáo viên | teacherUid == Auth UID và lớp thuộc giáo viên |
| Tài liệu | metadata chỉ đọc, theo lớp/giáo viên |

Các điều kiện truy vấn phải khớp Firestore Rules; lọc dữ liệu ở JavaScript không thay thế Rules.

## Tài khoản và an toàn

- Client không được create/update/delete users; role/status/class membership do chủ dự án thiết lập.
- Không có public signup và không nhúng thông tin quản trị.
- Học sinh có thể xem answer key được gửi tới trình duyệt; điểm client-side không phải điểm chính thức.
- Không nhập đề legacy có answer key trong mảng công khai vào luồng Spark nếu chưa chuyển đổi và kiểm tra riêng.

## Kiểm thử

CI run #604 xanh, gồm browser smoke desktop/mobile và E2E Auth + Firestore Emulator. E2E hiện kiểm tra đăng nhập Admin active và từ chối role student ở màn hình Admin; chưa thay thế kiểm thử toàn bộ teacher/student trên Firebase project thật.

## Còn trước khi phát hành

- PR #6 vẫn draft, chưa merge.
- Chủ dự án cần xác nhận GitHub Pages source = GitHub Actions.
- Cần kiểm thử tài khoản teacher/student trên Firebase project thử nghiệm trước khi thay production Rules hoặc public.
