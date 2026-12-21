# Kiểm toán tích hợp Frontend – EduQuiz Pro

Ngày kiểm tra: 21/12/2026  
Nhánh ứng dụng được rà soát: `main`  
Mục đích: ghi nhận các điểm cần xử lý trước khi chuyển cấp tài khoản từ trình duyệt sang Firebase Cloud Functions.

## Kết quả đã xác minh

1. **Đăng nhập học sinh và giáo viên** đang dùng Firebase Authentication với email nội bộ tạo từ username theo miền `@accounts.eduquiz.local`. Vì vậy miền email trong backend mới khớp với frontend hiện tại.
2. **Admin tạo giáo viên** hiện vẫn tạo tài khoản bằng Firebase Auth ở trình duyệt thông qua Firebase app phụ tên `EduQuizAccountProvisioner`, sau đó ghi hồ sơ vào `users/{uid}`.
3. **Giáo viên tạo học sinh** cũng đang dùng Firebase Auth app phụ và ghi trực tiếp hồ sơ vào Firestore. Hồ sơ học sinh hiện có `classId`, `teacherUid`, `createdBy`.
4. Frontend xác định lớp thuộc giáo viên bằng `categories/{classId}.ownerUid`. Endpoint `createManagedUser` cũng kiểm tra `ownerUid`, nên điều kiện sở hữu lớp hiện thống nhất.
5. Mật khẩu ở cả hai form cấp tài khoản hiện chỉ được kiểm tra tối thiểu **6 ký tự**, trong khi backend mới yêu cầu **8 ký tự**. Cần cập nhật giao diện và thông báo lỗi trước khi bật endpoint.
6. Form tự đăng ký học sinh hiện bị vô hiệu hóa và hiển thị thông báo liên hệ giáo viên. Không nên tự ý bật lại đăng ký công khai.
7. Frontend hiện tải dữ liệu giáo viên bằng các truy vấn trực tiếp đến Firestore (`categories`, `users`, `quizzes`, `submissions`). Chuyển cấp tài khoản sang Functions **không tự giải quyết** các quyền đọc/ghi dữ liệu này.

## Trình tự tích hợp an toàn

- [ ] Xác minh vị trí Firestore và cấu hình đúng `FUNCTIONS_REGION` trước khi triển khai Functions.
- [ ] Kiểm thử Functions bằng Firebase Emulator, gồm quyền Admin/Teacher, lớp không thuộc giáo viên, username trùng, và lỗi dở dang khi tạo Auth user.
- [ ] Đồng bộ chính sách mật khẩu tối thiểu 8 ký tự trên cả form Admin và form giáo viên.
- [ ] Chuyển hai luồng tạo tài khoản sang gọi `createManagedUser` bằng Firebase ID token hiện tại; không gửi mật khẩu hoặc token vào log.
- [ ] Chỉ bỏ code tạo Auth bằng app phụ sau khi endpoint đã triển khai và kiểm thử trên môi trường thử nghiệm.
- [ ] Thiết kế và kiểm thử Firestore Rules riêng cho từng collection trước khi mở quyền đọc/ghi; không dùng quyền public.
- [ ] Chuyển đáp án và chấm điểm nhạy cảm sang xử lý phía server trước khi coi hệ thống thi là sẵn sàng công khai.

## Những việc chưa được thực hiện

- Chưa sửa `index.html` và chưa thay đổi luồng đăng nhập/tạo tài khoản.
- Chưa triển khai Cloud Functions, chưa thay đổi Firestore Rules hoặc dữ liệu Firebase.
- Chưa bật GitHub Pages hoặc công bố website.
- Chưa xóa tài khoản mẫu hay dữ liệu mẫu; cần kiểm tra cách ứng dụng khởi tạo dữ liệu và xác định dữ liệu thật trước khi dọn.

## Kết luận

Có thể chuẩn bị tích hợp hai luồng cấp tài khoản, nhưng chưa nên bật trong production. Rủi ro lớn nhất hiện tại là frontend còn ghi/đọc Firestore trực tiếp trong khi Rules đang khóa mặc định, và backend mới chưa bao phủ các thao tác dữ liệu của ứng dụng.
