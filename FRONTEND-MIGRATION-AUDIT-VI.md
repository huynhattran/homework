# Kiểm toán tích hợp Frontend – EduQuiz Pro

Ngày kiểm tra: 21/12/2026  
Nhánh ứng dụng được rà soát: `backend/firebase-functions-foundation`  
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
- [x] Thêm transport adapters (chưa nối UI) cho quản lý lớp, chuyển học sinh, danh sách học sinh và danh sách đề; API teacher list hỗ trợ phân trang cursor.
- [ ] Thiết kế và kiểm thử Firestore Rules riêng cho từng collection trước khi mở quyền đọc/ghi; không dùng quyền public.
- [ ] Chuyển đáp án và chấm điểm nhạy cảm sang xử lý phía server trước khi coi hệ thống thi là sẵn sàng công khai.

## Những việc chưa được thực hiện

- Đã sửa `index.html`: thêm adapter API cho hai luồng cấp tài khoản, quản lý lớp, chuyển học sinh, danh sách học sinh/đề và luồng thi; đồng bộ mức mật khẩu 8 ký tự và thêm kiểm tra cú pháp JS trong CI. Các feature flag vẫn tắt nên luồng đang dùng chưa bị thay đổi.
- Đã gỡ username/password demo hard-code khỏi frontend và thêm regression test. Trang kiểm tra Firebase cũng đã được đồng bộ email nội bộ `@accounts.eduquiz.local`.
- Chưa triển khai Cloud Functions, chưa thay đổi Firestore Rules hoặc dữ liệu Firebase. Backend hiện kiểm tra cả username reservation và hồ sơ `users` có username trùng.
- Chưa bật GitHub Pages hoặc công bố website.
- Đã xóa tài khoản demo, mật khẩu demo và DEFAULT_QUIZZES có đáp án khỏi frontend. Hồ sơ local cũ được lọc bỏ trường password; localStorage không còn được dùng để xác thực. Quiz/submission legacy còn trên thiết bị không được dùng làm nguồn dữ liệu cloud.

## Kết luận

Có thể chuẩn bị tích hợp hai luồng cấp tài khoản, nhưng chưa nên bật trong production. Rủi ro lớn nhất hiện tại là frontend còn ghi/đọc Firestore trực tiếp trong khi Rules đang khóa mặc định, và backend mới chưa bao phủ các thao tác dữ liệu của ứng dụng.

## Cập nhật kiểm toán tích hợp

- Đã bổ sung transport adapter cho danh sách kết quả giáo viên; adapter chưa nối UI và không bật feature flag.
- Đã bổ sung công cụ migration quiz cũ sang schema v2, có dry-run mặc định, backup trong Firestore, kiểm tra dữ liệu nghiêm ngặt và batch nguyên tử. Chưa chạy trên Firebase thật.
- Đã bổ sung Firestore Rules Emulator tests cho quyền đọc hồ sơ cá nhân và deny toàn bộ collection đặc quyền/client writes. Đây là xác nhận Rules hiện tại vẫn khóa dữ liệu, không phải quy tắc production mới.
- Đã bổ sung composite indexes cho truy vấn danh sách đề và submissions.
- Đã sửa phân trang roster để không bỏ sót học sinh khi một trang có nhiều hơn giới hạn trả về.

- Backend bổ sung API danh sách đề đã xuất bản trong đúng lớp học sinh và API kết quả cá nhân chỉ truy vấn UID đang đăng nhập. Frontend có adapter cho hai API này và adapter tạo đề giáo viên; chưa nối UI/không bật cờ.


## Cập nhật API quản lý đề thi

- Backend có getTeacherQuiz/updateTeacherQuiz để giáo viên đọc và sửa câu hỏi/answer key của đề schema v2 do mình sở hữu khi chưa có attempt/submission.
- Nội dung và thời lượng bị khóa sau attempt đầu tiên; đề không bị xóa để bảo toàn lịch sử.
- Frontend editor đã có adapter tải/sửa đề qua API; endpoint chưa deploy và cần integration tests cho quyền sở hữu, lịch sử và race condition.

- Đã thêm frontend transport adapter manageTeacherQuiz để cập nhật tiêu đề/thời lượng và publish/unpublish; adapter chưa được gọi từ màn hình, feature flag vẫn tắt.
- Đã sửa transaction bắt đầu bài thi để khi phát hiện phiên đã hết hạn, trạng thái expired được commit trước khi trả lỗi 409 (trước đó transaction bị throw nên update trạng thái bị rollback).


## Tích hợp luồng máy chủ (có feature flag, chưa bật)

- Đã thêm nhánh tích hợp cho màn hình tải dữ liệu giáo viên/học sinh qua Functions, quản lý lớp, chuyển học sinh, tạo đề, bắt đầu attempt, nộp bài và nhận kết quả chấm máy chủ.
- Luồng thi máy chủ không tải đáp án trước khi nộp; không xáo trộn thứ tự A–D ở client để tránh sai lệch đáp án khi chấm server.
- Kết quả server có snapshot câu hỏi và đáp án đúng sau khi nộp để trang xem lại hoạt động trên cả thiết bị khác.
- USE_SERVER_DATA_FLOW, USE_SERVER_QUIZ_FLOW và USE_SERVER_ACCOUNT_PROVISIONING vẫn tắt vì Functions chưa deploy và dữ liệu hiện tại chưa được migration/kiểm thử trên project thật. Không bật cờ trước khi hoàn thành deploy + smoke test.
- API có rate limiting. App Check đã có chế độ enforce tùy chọn qua ENFORCE_APP_CHECK=true, nhưng chưa bật vì cần cấu hình App Check provider trong frontend.

- Đã bổ sung luồng đổi mật khẩu Firebase: reauthenticateWithCredential, updatePassword và xác nhận hoàn tất qua Functions; tài khoản mới có cờ yêu cầu đổi mật khẩu lần đầu.
