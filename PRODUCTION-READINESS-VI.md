# Báo cáo rà soát trước khi đưa EduQuiz Pro vào sử dụng thật

Ngày rà soát: 2026-12-21  
Repository: `huynhattran/homework`

## Kết luận

Có thể chuẩn bị hosting tĩnh bằng GitHub Pages, nhưng **chưa nên mở ứng dụng hiện tại cho học sinh/giáo viên sử dụng dữ liệu thật**. Các luồng Firebase trên giao diện và cấu hình bảo mật Firestore hiện chưa khớp nhau. Việc chỉ bật hosting không giải quyết được backend.

## Các điểm chặn đã xác minh

1. **Firestore Rules đang khóa phần lớn ứng dụng.** `firestore.rules` chỉ cho người dùng đọc hồ sơ `users/{uid}` của chính họ; mọi ghi vào `users` và mọi truy cập collection khác đều bị từ chối. Trong khi đó `index.html` đang đọc/ghi trực tiếp `categories`, `quizzes`, `submissions`, `answer_keys` và `users`. Nới rule thành public read/write sẽ làm lộ và cho phép sửa dữ liệu, không phải cách khắc phục.

2. **Cấp tài khoản đang được thực hiện từ trình duyệt.** `createFirebaseManagedAccount` và `createManagedStudent` gọi Firebase Authentication tạo tài khoản ngay trên client; các thao tác ghi hồ sơ người dùng cũng xuất phát từ trình duyệt. Cần chuyển việc cấp tài khoản sang backend có xác thực vai trò và kiểm tra quyền lớp.

3. **Tên email nội bộ không thống nhất.** Frontend tạo email `@accounts.eduquiz.local`, trong khi Netlify Function `admin-create-user.mjs` và `username-lookup.mjs` dùng `@eduquiz.invalid`. Hai cách này không đăng nhập cùng một tài khoản Firebase.

4. **Schema hồ sơ không thống nhất.** Function backend lưu `fullName`; giao diện hiện đọc `name`. Backend cũng yêu cầu mật khẩu tối thiểu 8 ký tự, còn giao diện hiện chấp nhận từ 6 ký tự. Cần chốt một schema và một chính sách mật khẩu trước khi nối hai phía.

5. **Dữ liệu mẫu và đáp án có trong mã frontend.** Các tài khoản đăng nhập mẫu hard-code (`hocsinh`/`giaovien`) đã được gỡ khỏi frontend và có regression test. Tuy nhiên, `index.html` vẫn chứa dữ liệu bài kiểm tra mẫu có trường đáp án/giải thích và dữ liệu bài nộp mẫu; không được coi dữ liệu này là dữ liệu riêng tư hoặc dùng làm kho đáp án thật.

6. **Chấm điểm cần được tin cậy ở backend.** Việc gửi bài và dữ liệu kết quả hiện có thao tác từ client. Đáp án đúng phải nằm trong vùng chỉ backend đọc được; backend mới xác thực bài nộp và tính điểm.

7. **Netlify Functions không chạy trên GitHub Pages.** Các file trong `netlify/functions/` không tự trở thành API khi chỉ đưa HTML lên GitHub Pages. Cần triển khai backend riêng, ví dụ Firebase Cloud Functions, rồi cấu hình frontend gọi endpoint đó.

## Trình tự xử lý đề xuất

1. Chốt schema `users`, `categories/classes`, `quizzes/questions`, `answer_keys`, `submissions` và quy tắc vai trò.
2. Chuyển cấp tài khoản, quản lý lớp, lưu đề, nộp bài và chấm điểm sang Firebase Cloud Functions.
3. Đổi frontend sang gọi API; bỏ luồng tạo tài khoản và ghi dữ liệu đặc quyền trực tiếp từ trình duyệt.
4. Viết Firestore Rules theo từng collection và kiểm thử bằng Firebase Emulator Suite với vai trò admin/teacher/student; không mở quyền công khai.
5. Tiếp tục loại bỏ hoặc cô lập dữ liệu bài kiểm tra/bài nộp mẫu khỏi môi trường production; kiểm tra khả năng lộ đáp án và thử nghiệm bằng project/test accounts riêng.
6. Khi kiểm thử đạt, cấu hình domain GitHub Pages trong Firebase Authentication và mới bật public deployment.


## Phát hiện bổ sung khi rà soát luồng dữ liệu

- Hàm `syncTeacherQuizToCloud` hiện ghi toàn bộ đối tượng đề thi, gồm cả mảng `questions`, vào `quizzes/{quizId}`. Nếu các câu hỏi có trường `answer`, `correctAnswer` hoặc `explanation`, dữ liệu đáp án nằm cùng document với dữ liệu đề thi. Không được mở quyền đọc document này cho học sinh.
- Luồng kết thúc bài thi hiện tự tính `score`, `correctCount`, `wrongCount` trên trình duyệt rồi ghi các trường này cùng `userAnswers` và `questionsSnapshot` vào `submissions`. Backend phải tự chấm từ answer key; không được tin điểm do client gửi.
- Nhánh khởi tạo dữ liệu có tách câu hỏi và đáp án thành `quizzes/{quizId}/questions` và `answer_keys/{quizId}/items`, nhưng cấu trúc này chưa đồng bộ với luồng tải bài hiện tại (đang chờ mảng `questions` trên quiz document). Cần migration và thay đổi frontend đồng bộ trước khi triển khai Rules.
- Chi tiết schema, thao tác Firestore và kế hoạch API được ghi tại `FIRESTORE-DATA-MIGRATION-PLAN-VI.md`.

## Hosting tĩnh

Workflow trong PR này chỉ đóng gói `index.html` ở thư mục gốc. Nó không triển khai Netlify Functions, không thay Firestore Rules và không thay đổi dữ liệu Firebase. Vì các điểm chặn trên, PR được để ở trạng thái draft cho tới khi hoàn tất rà soát bảo mật và backend.


## Hardening đã thực hiện trong nhánh backend

- Đã xóa tài khoản và mật khẩu demo được nhúng trong frontend; form đăng nhập giáo viên không còn hiển thị thông tin đăng nhập mẫu.
- Đã thêm `functions/frontend-security.test.js` để CI phát hiện việc vô tình đưa tài khoản demo trở lại và bảo đảm hai feature flag migration vẫn tắt cho tới khi tích hợp hoàn chỉnh.
- CI chạy unit tests và kiểm tra cú pháp JavaScript frontend thành công sau thay đổi này.

## API danh sách kết quả (backend, chưa triển khai)

Nhánh backend bổ sung `GET /teacherSubmissions`. Endpoint yêu cầu giáo viên đăng nhập, xác minh quyền sở hữu đối với đề/lớp/học sinh trước khi lọc và chỉ trả kết quả thuộc giáo viên đó. Response gồm thông tin học sinh, điểm, thời gian và trạng thái đúng/sai từng câu; không trả answer key hoặc lời giải. API hỗ trợ cursor phân trang. Truy vấn nhiều bộ lọc có thể cần composite index Firestore. Chưa deploy, chưa nối giao diện và cần Emulator tests cho truy cập chéo trước production.

## Cập nhật công việc backend và kiểm thử

- Đã bổ sung API teacher: quản lý lớp, chuyển học sinh, danh sách học sinh, danh sách đề, danh sách kết quả.
- Đã bổ sung API student: danh sách đề đã xuất bản trong đúng lớp và danh sách kết quả chỉ thuộc học sinh đang đăng nhập.
- Đã bổ sung API tạo đề, phân phối câu hỏi không có đáp án, quản lý attempt phía server và chấm điểm phía server.
- API kết quả phân biệt kết quả cũ do client chấm với kết quả đã xác minh bởi backend qua `verifiedByServer`.
- Đã thêm công cụ migration quiz cũ chạy dry-run mặc định; chỉ chuyển các đề có metadata/chủ sở hữu/đáp án đầy đủ, backup trước khi thay đổi và tách answer key khỏi document đề. Chưa chạy trên dữ liệu thật.
- Đã thêm Firestore composite indexes cho truy vấn teacher/student.
- Đã thêm Firestore Rules Emulator tests. Kết quả xác nhận Rules hiện tại chỉ cho đọc hồ sơ của chính mình và từ chối truy cập trực tiếp các collection đặc quyền.
- Đã sửa phân trang roster để không bỏ sót học sinh; chuẩn hóa review trả về từ API kết quả.
- Frontend đã có thêm transport adapters, nhưng các màn hình vẫn chưa được chuyển hoàn chỉnh sang API. Cờ migration tiếp tục tắt.

## Các điểm chặn còn lại trước production

1. Chuyển toàn bộ màn hình giáo viên/học sinh sang API mới; loại bỏ truy cập Firestore trực tiếp và luồng chấm điểm client.
2. Bổ sung API chỉnh sửa/xóa đề với quy tắc an toàn khi đã có attempt/submission; hoàn thiện chính sách thi lại và công bố đáp án.
3. Viết Emulator integration tests cho Functions authorization, truy cập chéo lớp, tạo tài khoản, concurrency của attempt và kết quả.
4. Triển khai App Check và rate limiting; cấu hình/kiểm tra trên môi trường thử nghiệm.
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
- Attempt được tạo cùng transaction kiểm tra trạng thái công khai của đề; học sinh đang làm vẫn được tiếp tục/nộp khi đề bị ẩn. Thời lượng bị khóa sau khi có attempt đầu tiên.
- Kết quả lưu snapshot câu hỏi và review chấm máy chủ, giúp xem lại trên thiết bị khác mà không phải công khai answer key trước khi nộp.

- Frontend đã có màn hình yêu cầu đổi mật khẩu lần đầu cho tài khoản được cấp mới; đổi mật khẩu qua Firebase Authentication thay vì sửa mật khẩu trong localStorage. Cờ hồ sơ được cập nhật qua Functions.
