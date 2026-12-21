# Phần 4 — xác minh Firebase production (Spark-only)

Ngày rà soát: 21/12/2026

## Trạng thái

- [x] Firebase project ID trong frontend là `eduquiz-bef6d`.
- [x] Firebase Auth dùng `eduquiz-bef6d.firebaseapp.com` làm authDomain.
- [x] Frontend bật luồng Firebase Auth + Firestore Spark; không bật Cloud Functions/Storage.
- [x] Rules file được cấu hình trong `firebase.json` là `firestore.spark.rules`.
- [x] Rules candidate có kiểm thử Emulator; CI #607 thành công.
- [x] GitHub Pages đã triển khai và workflow xác minh phản hồi website thành công.
- [x] Theo xác nhận trước đây của chủ dự án: Email/Password đã bật, domain `huynhattran.github.io` đã thêm vào Authorized domains và đã tạo tài khoản thử nghiệm.
- [ ] Chưa có xác minh độc lập trong Firebase Console rằng đúng Rules đã publish lên project thật.
- [ ] Chưa có kết quả kiểm thử đăng nhập/Firestore với tài khoản thật trên project thật do trợ lý quan sát được.
- [ ] Chưa xác nhận được dữ liệu thực tế trong `users/{uid}` có role/status/class mapping chính xác.

## Kiểm tra trong Firebase Console

Mở Firebase Console, chọn project `eduquiz-bef6d`.

### 1. Authentication

Vào **Authentication → Settings → Authorized domains**:
- Phải có `huynhattran.github.io`.
- Giữ `eduquiz-bef6d.firebaseapp.com` nếu đang có.
- Không xóa domain mặc định nếu chưa hiểu tác động.

Vào **Authentication → Sign-in method**:
- Xác nhận **Email/Password** đang bật.
- Không gửi mật khẩu hoặc mã xác thực cho bất kỳ ai.

### 2. Firestore Rules

Vào **Firestore Database → Rules**:
- Xác nhận Rules đang publish đúng nội dung của file `firestore.spark.rules` trong nhánh `main`.
- File `firestore.rules` là cấu hình deny-by-default cũ; không nhầm hai file.
- Không dùng Test mode, không thêm `allow read, write: if true`, không mở quyền toàn bộ collection.
- Không thay Rules chỉ dựa trên việc Emulator xanh; cần đối chiếu nội dung đang publish với file trong repo.

Lưu ý: `firebase.json` hiện trỏ CLI tới `firestore.spark.rules`. Điều này chỉ xác định file khi deploy bằng Firebase CLI; nó không chứng minh Rules đã được publish lên project thật.

### 3. Hồ sơ và phân quyền

Trong Firestore, kiểm tra hồ sơ theo UID tương ứng tại `users/{uid}`:
- Admin: `role: "admin"`, `status: "active"`.
- Giáo viên: `role: "teacher"`, `status: "active"`.
- Học sinh: `role: "student"`, `status: "active"`, có `classId` và `teacherUid` khớp lớp được phân công.
- Không cấp role bằng cách sửa JavaScript trên trình duyệt.
- Không đăng thông tin cá nhân, UID hoặc dữ liệu tài khoản thật vào issue công khai.

### 4. Kiểm tra chức năng bằng tài khoản thử nghiệm

Dùng tài khoản thử nghiệm riêng, không dùng dữ liệu học sinh thật:
1. Admin đăng nhập đúng màn hình Admin; Admin chỉ xem dữ liệu, không sửa dữ liệu.
2. Giáo viên đăng nhập, chỉ thấy lớp do UID của giáo viên sở hữu.
3. Giáo viên tạo lớp và đề luyện tập theo luồng Spark; câu hỏi công khai không chứa đáp án.
4. Học sinh được gán lớp đăng nhập và chỉ thấy đề đã publish của đúng lớp.
5. Học sinh nộp bài luyện tập; giáo viên xem được bài nộp của lớp mình.
6. Học sinh ở lớp khác không đọc được lớp, đề, answer key hoặc bài nộp không thuộc quyền.
7. Tài khoản thiếu hồ sơ, sai role hoặc không active phải bị từ chối và đăng xuất.

Nếu bất kỳ bước nào thất bại, dừng thử nghiệm và không mở quyền Rules rộng hơn để chữa lỗi.

## Giới hạn bảo mật của gói Spark

- Đây là hệ thống luyện tập cho nhóm nhỏ, không phải hệ thống thi chính thức.
- Answer key được học sinh đúng lớp đọc để tự chấm; học sinh có thể xem đáp án qua trình duyệt.
- Điểm do client tính có thể bị sửa; bài nộp không phải điểm thi được xác thực từ máy chủ.
- Hồ sơ/role được chủ dự án cấp thủ công; frontend không thể tự tạo hồ sơ phân quyền.
- Firebase App Check site key hiện để trống. Không bật App Check enforcement trước khi đăng ký provider, cấu hình site key và kiểm thử token.
- Không bật Blaze/Cloud Billing, không deploy Cloud Functions hoặc Firebase Storage theo yêu cầu miễn phí.

## Tiêu chí đóng phần 4

Phần cấu hình mã nguồn và tài liệu đã được rà soát. Phần xác minh production chỉ được đánh dấu hoàn tất khi chủ dự án kiểm tra đủ các mục trong Firebase Console và chạy thành công các bài thử tài khoản thật ở trên. Không thể đánh dấu thay cho thao tác thực tế chưa được xác nhận.
