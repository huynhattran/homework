# Báo cáo rà soát trước khi đưa EduQuiz Pro vào sử dụng thật

Ngày rà soát: 2026-12-21  
Repository: `huynhattran/homework`

## Kết luận

Có thể chuẩn bị hosting tĩnh bằng GitHub Pages, nhưng **chưa nên mở ứng dụng cho người dùng thật**. Rà soát `index.html` trên nhánh backend xác nhận Firestore trực tiếp từ trình duyệt hiện chỉ đọc hồ sơ `users/{uid}` của chính người đăng nhập; dữ liệu nghiệp vụ đi qua các adapter Firebase Functions. Tuy nhiên `USE_SERVER_DATA_FLOW`, `USE_SERVER_QUIZ_FLOW` và `USE_SERVER_ACCOUNT_PROVISIONING` vẫn tắt; logic lưu trữ cục bộ/đề cũ vẫn còn và chưa được xác minh end-to-end. Cloud Functions chưa deploy và dữ liệu chưa migration.

## Các điểm chặn đã xác minh

1. **Firestore Rules đang khóa phần lớn ứng dụng.** `firestore.rules` chỉ cho người dùng đọc hồ sơ `users/{uid}` của chính họ; mọi ghi vào `users` và mọi truy cập collection khác đều bị từ chối. Các adapter backend đã được nối có điều kiện; rà soát mã hiện tại không thấy truy cập trực tiếp từ browser vào các collection nghiệp vụ. Chỉ hồ sơ cá nhân được đọc trực tiếp. Không nới Rules thành public read/write.

2. **Cấp tài khoản:** có adapter cấp tài khoản qua Cloud Functions, nhưng `USE_SERVER_ACCOUNT_PROVISIONING` hiện tắt. Phải xác minh mọi đường cấp tài khoản cũ đã bị vô hiệu hóa trong luồng đang chạy trước khi bật; không coi adapter là migration hoàn tất.

3. **Tên email nội bộ:** frontend và Firebase Functions hiện thống nhất `@accounts.eduquiz.local`. Các Netlify Functions cũ vẫn dùng domain khác nhưng không được triển khai trên GitHub Pages và không còn là backend mục tiêu.

4. **Schema hồ sơ:** backend mới lưu cả `name` và `fullName` để tương thích; form cấp tài khoản và backend thống nhất mật khẩu 8–128 ký tự. Luồng đổi mật khẩu Firebase lần đầu đã có, nhưng cần deploy và smoke-test.

5. **Dữ liệu cũ trên thiết bị.** Đã xóa DEFAULT_QUIZZES khỏi mã frontend và không còn tài khoản demo. Dữ liệu quiz/submission legacy có thể còn trong localStorage/IndexedDB của thiết bị cũ; không được đồng bộ trực tiếp. Chỉ migration quiz qua CLI sau dry-run và backup; submission legacy vẫn được gắn nhãn chưa xác minh.

6. **Chấm điểm:** backend đã tách câu hỏi/answer key, quản lý attempt theo đồng hồ máy chủ và chấm điểm server-side. Frontend đã nối nhánh thi server; tài khoản Firebase bị khóa khỏi luồng chấm điểm client khi feature flag server chưa bật.

7. **Netlify Functions không chạy trên GitHub Pages.** Các file trong `netlify/functions/` không tự trở thành API khi chỉ đưa HTML lên GitHub Pages. Cần triển khai backend riêng, ví dụ Firebase Cloud Functions, rồi cấu hình frontend gọi endpoint đó.

## Trình tự xử lý đề xuất

1. Đã chốt schema nền tảng cho `users`, `categories`, `quizzes/questions`, `answer_keys`, `submissions` và ownership.
2. Đã xây dựng Functions cho cấp tài khoản, quản lý lớp, đề thi, attempt và chấm điểm.
3. Đã chuẩn bị adapters cho nhiều màn hình, nhưng chưa hoàn tất migration toàn bộ UI và luồng dữ liệu; code Firestore cũ vẫn còn và cần được thay thế hoặc khóa an toàn.
4. Firestore Rules vẫn deny-by-default; cần Functions integration tests và smoke-test thực tế trước khi bật feature flags.
5. Kiểm tra dữ liệu legacy còn trên từng thiết bị và chạy migration quiz có phê duyệt; không dùng localStorage làm nguồn dữ liệu production.
6. Khi kiểm thử đạt, cấu hình domain GitHub Pages trong Firebase Authentication và mới bật public deployment.


## Phát hiện bổ sung khi rà soát luồng dữ liệu

- Luồng cũ từng ghi toàn bộ đề có đáp án vào một document; frontend mới đã bỏ đường ghi này. API tạo/sửa đề hiện lưu câu hỏi công khai trong `quizzes/{id}/questions` và đáp án riêng tại `answer_keys/{id}/items`.
- Luồng thi cũ từng chấm điểm ở client. Frontend hiện khóa luồng đó đối với tài khoản Firebase; khi bật server flow, backend tự chấm từ answer key và bỏ qua score/time do client gửi.
- Schema v2 đã thống nhất giữa backend và frontend adapter. Đề cũ schema v1 vẫn cần chạy migration dry-run, backup và phê duyệt apply trước khi học sinh truy cập.
- Chi tiết schema, thao tác Firestore và kế hoạch API được ghi tại `FIRESTORE-DATA-MIGRATION-PLAN-VI.md`.

## Hosting tĩnh

Workflow trong PR này chỉ đóng gói `index.html` ở thư mục gốc. Nó không triển khai Netlify Functions, không thay Firestore Rules và không thay đổi dữ liệu Firebase. Vì các điểm chặn trên, PR được để ở trạng thái draft cho tới khi hoàn tất rà soát bảo mật và backend.


## Hardening đã thực hiện trong nhánh backend

- Đã xóa tài khoản và mật khẩu demo được nhúng trong frontend; form đăng nhập giáo viên không còn hiển thị thông tin đăng nhập mẫu.
- Đã thêm `functions/frontend-security.test.js` để CI phát hiện việc vô tình đưa tài khoản demo trở lại và bảo đảm hai feature flag migration vẫn tắt cho tới khi tích hợp hoàn chỉnh.
- CI chạy unit tests và kiểm tra cú pháp JavaScript frontend thành công sau thay đổi này.

## API danh sách kết quả (backend, chưa triển khai)

Backend có `GET /teacherSubmissions` với ownership checks, bộ lọc và cursor; frontend đã nối dashboard kết quả. CI có Functions Emulator integration tests cho server grading/attempts; cần smoke-test thực tế sau deploy.

## Cập nhật công việc backend và kiểm thử

- Đã bổ sung API teacher: quản lý lớp, chuyển học sinh, danh sách học sinh, danh sách đề, danh sách kết quả.
- Đã bổ sung API student: danh sách đề đã xuất bản trong đúng lớp và danh sách kết quả chỉ thuộc học sinh đang đăng nhập.
- Đã bổ sung API tạo đề, phân phối câu hỏi không có đáp án, quản lý attempt phía server và chấm điểm phía server.
- API kết quả phân biệt kết quả cũ do client chấm với kết quả đã xác minh bởi backend qua `verifiedByServer`.
- Đã thêm công cụ migration quiz cũ chạy dry-run mặc định; chỉ chuyển các đề có metadata/chủ sở hữu/đáp án đầy đủ, backup trước khi thay đổi và tách answer key khỏi document đề. Chưa chạy trên dữ liệu thật.
- Đã thêm Firestore composite indexes cho truy vấn teacher/student.
- Đã thêm Firestore Rules Emulator tests. Kết quả xác nhận Rules hiện tại chỉ cho đọc hồ sơ của chính mình và từ chối truy cập trực tiếp các collection đặc quyền.
- Đã sửa phân trang roster để không bỏ sót học sinh; chuẩn hóa review trả về từ API kết quả.
- Frontend có API adapters cho nhiều màn hình, nhưng chưa hoàn tất migration toàn bộ UI và luồng dữ liệu; các feature flag tiếp tục tắt cho tới khi code cũ được thay thế/khóa an toàn, Functions deploy, migration hoàn tất và smoke-test đạt.

## Các điểm chặn còn lại trước production

1. Kiểm tra end-to-end trên môi trường thử nghiệm; upload tệp đính kèm vẫn bị tắt cho tới khi cấu hình Firebase Storage và Rules. Hướng dẫn dạng văn bản đã có API server.
2. API sửa đề chỉ cho phép khi chưa có attempt/submission; không xóa đề; chính sách hiện tại là một attempt/học sinh/đề và không thi lại.
3. CI đã có Functions/Auth/Firestore Emulator integration tests cho ownership, phân tách đáp án, server grading, attempt lifecycle, concurrent submission, tài liệu lớp và đổi mật khẩu; cần tiếp tục mở rộng ma trận và smoke-test sau deploy.
4. Rate limiting đã có; cấu hình Firebase App Check provider ở frontend rồi mới bật `ENFORCE_APP_CHECK`.
5. Chạy migration dry-run trên project thật, kiểm tra báo cáo và backup; chỉ chủ dự án được phép quyết định chạy apply.
6. Xác minh Firestore region, thiết lập billing an toàn bởi chủ dự án/người lớn có trách nhiệm, deploy Functions và smoke-test.
7. Chỉ sau đó mới bật GitHub Pages; PR #1 và PR #2 hiện vẫn draft và chưa merge.


## Cập nhật quản lý đề thi

- Đã bổ sung getTeacherQuiz/updateTeacherQuiz để đọc/sửa câu hỏi và answer key riêng tư cho đúng giáo viên sở hữu.
- Chỉ cho sửa nội dung khi đề chưa có attempt/submission; thời lượng khóa sau attempt đầu tiên; không hỗ trợ xóa đề để bảo toàn lịch sử.
- Frontend editor đã nối adapter có điều kiện, nhưng feature flag tắt và backend chưa deploy; cần kiểm thử tích hợp trước production.


## Cập nhật tích hợp backend

- Frontend có nhánh tích hợp server-backed data cho dashboard giáo viên/học sinh, CRUD lớp, chuyển học sinh, tạo đề, attempt server-clock, nộp bài và xem kết quả. Các feature flag vẫn tắt; chưa được coi là migration hoàn chỉnh.
- Bài thi server giữ nguyên nhãn lựa chọn A–D khi gửi lên backend để bảo đảm đáp án được chấm chính xác; không gửi điểm hoặc thời gian do client tự tính.
- Backend đã thêm giới hạn tốc độ theo người dùng/endpoint; App Check có thể enforce qua biến môi trường nhưng chưa bật vì frontend chưa cấu hình provider.
- Attempt được tạo cùng transaction kiểm tra trạng thái công khai; API không cho ẩn đề khi còn attempt đang làm. Thời lượng bị khóa sau attempt đầu tiên.
- Kết quả lưu snapshot câu hỏi và review chấm máy chủ, giúp xem lại trên thiết bị khác mà không phải công khai answer key trước khi nộp.

- Frontend đã có màn hình yêu cầu đổi mật khẩu lần đầu cho tài khoản được cấp mới; đổi mật khẩu qua Firebase Authentication/Functions thay vì lưu mật khẩu trong localStorage. Cờ hồ sơ được cập nhật qua Functions.

- Hướng dẫn bài tập dạng văn bản đã có API riêng theo lớp và ownership; upload tệp đính kèm vẫn chưa bật vì chưa cấu hình Firebase Storage/Rules.
