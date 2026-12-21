# Kiểm toán tích hợp Frontend – EduQuiz Pro

Ngày kiểm tra: 21/12/2026  
Nhánh ứng dụng được rà soát: `main`  
Mục đích: ghi nhận các điểm cần xử lý trước khi chuyển cấp tài khoản từ trình duyệt sang Firebase Cloud Functions.

## Kết quả đã xác minh

1. **Đăng nhập học sinh và giáo viên** đang dùng Firebase Authentication với email nội bộ tạo từ username theo miền `@accounts.eduquiz.local`. Vì vậy miền email trong backend mới khớp với frontend hiện tại.
2. **Admin tạo giáo viên** hiện vẫn tạo tài khoản bằng Firebase Auth ở trình duyệt thông qua Firebase app phụ tên `EduQuizAccountProvisioner`, sau đó ghi hồ sơ vào `users/{uid}`.
3. **Giáo viên tạo học sinh** cũng đang dùng Firebase Auth app phụ và ghi trực tiếp hồ sơ vào Firestore. Hồ sơ học sinh hiện có `classId`, `teacherUid`, `createdBy`.
4. Frontend xác định lớp thuộc giáo viên bằng `categories/{classId}.ownerUid`. Endpoint `createManagedUser` cũng kiểm tra `ownerUid`, nên điều kiện sở hữu lớp hiện thống nhất.
5. Backend yêu cầu mật khẩu **8–128 ký tự**. Hai form frontend hiện đã đồng bộ kiểm tra tối thiểu 8 ký tự; ô mật khẩu học sinh cũng được đổi sang kiểu password.
6. Form tự đăng ký học sinh hiện bị vô hiệu hóa và hiển thị thông báo liên hệ giáo viên. Không nên tự ý bật lại đăng ký công khai.
7. Frontend hiện tải dữ liệu giáo viên bằng các truy vấn trực tiếp đến Firestore (`categories`, `users`, `quizzes`, `submissions`). Chuyển cấp tài khoản sang Functions **không tự giải quyết** các quyền đọc/ghi dữ liệu này.

## Trình tự tích hợp an toàn

- [ ] Xác minh vị trí Firestore và cấu hình đúng `FUNCTIONS_REGION` trước khi triển khai Functions.
- [ ] Kiểm thử Functions bằng Firebase Emulator, gồm quyền Admin/Teacher, lớp không thuộc giáo viên, username trùng, và lỗi dở dang khi tạo Auth user.
- [x] Đồng bộ chính sách mật khẩu tối thiểu 8 ký tự trên cả form Admin và form giáo viên.
- [x] Thêm adapter gọi `createManagedUser` bằng Firebase ID token; không ghi token hoặc mật khẩu vào log. Adapter đang được khóa bằng feature flag mặc định tắt.
- [ ] Bật adapter sau khi endpoint đã triển khai và kiểm thử trên môi trường thử nghiệm; sau đó mới xóa code tạo Auth bằng app phụ.
- [ ] Thiết kế và kiểm thử Firestore Rules riêng cho từng collection trước khi mở quyền đọc/ghi; không dùng quyền public.
- [ ] Chuyển đáp án và chấm điểm nhạy cảm sang xử lý phía server trước khi coi hệ thống thi là sẵn sàng công khai.

## Những việc chưa được thực hiện

- Đã sửa `index.html`: thêm adapter API cho hai luồng cấp tài khoản, đồng bộ mức mật khẩu 8 ký tự và thêm kiểm tra cú pháp JS trong CI. Feature flag vẫn tắt nên luồng đang dùng chưa bị thay đổi.
- Chưa triển khai Cloud Functions, chưa thay đổi Firestore Rules hoặc dữ liệu Firebase. Backend hiện kiểm tra cả username reservation và hồ sơ `users` có username trùng.
- Chưa bật GitHub Pages hoặc công bố website.
- Chưa xóa tài khoản mẫu hay dữ liệu mẫu; cần kiểm tra cách ứng dụng khởi tạo dữ liệu và xác định dữ liệu thật trước khi dọn.

## Kết luận

Có thể chuẩn bị tích hợp hai luồng cấp tài khoản, nhưng chưa nên bật trong production. Rủi ro lớn nhất hiện tại là frontend còn ghi/đọc Firestore trực tiếp trong khi Rules đang khóa mặc định, và backend mới chưa bao phủ các thao tác dữ liệu của ứng dụng.
