# Kế hoạch chuyển dữ liệu EduQuiz Pro sang backend an toàn

Ngày rà soát: 21/12/2026  
Phạm vi: schema và thao tác Firestore được gọi từ `index.html`.

## 1. Trạng thái Firestore Rules hiện tại

- Người dùng đã đăng nhập chỉ đọc được `users/{uid}` của chính mình.
- Client không được ghi `users`, không được đọc/ghi `usernames`.
- Mọi collection khác đang bị từ chối đọc/ghi.
- Đây là cấu hình đóng an toàn trong giai đoạn chuyển đổi. Không thay bằng `allow read, write: if true` để chữa lỗi giao diện.

## 2. Schema và rủi ro đã thấy trong frontend

| Collection | Trường/đường dẫn quan sát được | Rủi ro và yêu cầu |
|---|---|---|
| `users/{uid}` | `uid`, `username`, `name`, `role`, `status`, `classId`, `teacherUid`, `createdBy` | Client chỉ nên đọc hồ sơ của chính mình. Cấp/sửa vai trò và hồ sơ phải qua backend. |
| `usernames/{username}` | Reservation username do Functions tạo | Chỉ backend được đọc/ghi. |
| `categories/{classId}` | `name`, `ownerUid`, `createdBy`, `icon` | Mọi thao tác phải kiểm tra giáo viên sở hữu lớp. |
| `quizzes/{quizId}` | Metadata như `categoryId`, `teacherUid`, `ownerUid`; hàm `syncTeacherQuizToCloud` hiện ghi cả mảng `questions` vào document | Mảng câu hỏi có thể chứa `answer`, `correctAnswer` và `explanation`; không được cấp quyền đọc document này cho học sinh trước khi loại bỏ đáp án khỏi dữ liệu công khai. |
| `quizzes/{quizId}/questions/{questionId}` | Nhánh import tách câu hỏi công khai và loại bỏ `answer`, `correctAnswer`, `explanation` | Chỉ chứa nội dung câu hỏi và lựa chọn được phép hiển thị. |
| `answer_keys/{quizId}/items/{questionId}` | `answer`, `correctAnswer`, `explanation` | Dữ liệu bí mật; chỉ backend được đọc/ghi. Không cấp quyền đọc trực tiếp cho học sinh hoặc giáo viên. |
| `submissions/{submissionId}` | `studentUid`, `teacherUid`, `quizId`, `score`, `correctCount`, `wrongCount`, `userAnswers`, `questionsSnapshot` | Frontend hiện tự tính điểm rồi ghi kết quả. Điểm và snapshot do client gửi không đáng tin cậy; backend phải tự chấm. |

## 3. Những luồng hiện chưa thể mở bằng Rules

- Giáo viên đọc toàn bộ `categories`, học sinh đọc lớp được gán, và hai vai trò truy vấn `quizzes`/`submissions` theo lớp hoặc người dùng.
- Giáo viên truy vấn học sinh theo `createdBy`; thao tác chuyển lớp đang ghi trực tiếp vào `users/{uid}`. Backend đã có endpoint `moveStudentToClass` xác minh giáo viên tạo/quản lý học sinh và sở hữu lớp đích.
- Tạo/sửa/xóa lớp đang ghi trực tiếp `categories`. Backend đã có endpoint `teacherClasses` với kiểm tra `ownerUid`; frontend chưa chuyển sang endpoint này.
- Lưu/xóa bài kiểm tra đang ghi trực tiếp `quizzes`.
- Học sinh đang gửi cả điểm và câu trả lời đã chấm từ trình duyệt lên `submissions`.
- Hàm khởi tạo database trên trình duyệt đang tách đáp án sang `answer_keys`, nhưng Rules hiện tại không cho client ghi collection này.

Vì vậy, chỉ chuyển hai luồng cấp tài khoản sang Functions vẫn chưa làm ứng dụng hoạt động đa thiết bị. Không nới Rules để cho phép các thao tác trên một cách tổng quát.

## 4. API backend cần hoàn thiện

1. **Lớp học:** tạo, sửa, xóa, liệt kê lớp của giáo viên; xác minh `ownerUid` ở server; không xóa lớp còn học sinh/bài nộp.
2. **Học sinh:** API liệt kê học sinh theo giáo viên đã có phân trang cursor; API chuyển lớp kiểm tra học sinh do giáo viên quản lý và lớp đích thuộc giáo viên. Cần kiểm thử Emulator và nối UI.
3. **Đề thi:** API tạo đề và liệt kê metadata đề của giáo viên đã có; câu hỏi công khai và answer key được tách riêng. API sửa/xóa chưa có; cần bổ sung sau khi chốt quy tắc xử lý bài đã có lượt thi.
4. **Bài được giao:** trả về bài đã xuất bản trong đúng lớp của học sinh, chỉ kèm câu hỏi/lựa chọn công khai.
5. **Nộp bài và chấm:** nhận `quizId` cùng câu trả lời; xác minh học sinh thuộc lớp được giao; tự lấy answer key và tự tính điểm ở server; không tin `score`, `correctCount` hoặc `questionsSnapshot` từ client.
6. **Kết quả:** giáo viên chỉ xem kết quả thuộc lớp/bài mình quản lý; học sinh chỉ xem bài nộp của chính mình. Việc trả đáp án/giải thích phải theo chính sách thời điểm công bố do chủ ứng dụng quyết định.

## 5. Trình tự chuyển đổi bắt buộc

- [ ] Chốt schema và chính sách thời điểm công bố đáp án.
- [ ] Tạo test Firebase Emulator cho ma trận Admin/Teacher/Student và kiểm tra truy cập chéo lớp. (Chưa có Emulator integration tests.)
- [x] Xây dựng API nền cho tạo/liệt kê/sửa/xóa lớp và chuyển học sinh giữa các lớp cùng giáo viên quản lý. Các API này chưa deploy và chưa nối frontend.
- [x] Xây dựng API nền cho danh sách học sinh, tạo/liệt kê đề, phân phối câu hỏi, phiên thi và chấm điểm; các API chưa deploy/chưa nối UI.
- [ ] Hoàn thiện API sửa/xóa đề với khóa an toàn khi đã có lượt thi, API kết quả theo vai trò và luồng công bố đáp án.
- [ ] Sửa frontend dùng API; không còn đọc/ghi trực tiếp collection đặc quyền.
- [ ] Viết công cụ migration chạy bằng Admin SDK, có backup, dry-run, log số lượng, xử lý trùng ID và có thể chạy lặp an toàn.
- [ ] Chuyển đề cũ có mảng `questions` nhúng sang câu hỏi công khai + answer key riêng; xác minh không còn bản sao đáp án trong document học sinh đọc được.
- [ ] Chỉ sau khi Emulator tests đạt mới viết Firestore Rules tối thiểu và triển khai.
- [ ] Thử nghiệm bằng tài khoản và dữ liệu kiểm thử riêng trước khi dùng dữ liệu thật.

## 6. Các điểm chưa được thay đổi

- Không có Firestore Rules nào được nới.
- Không có dữ liệu Firebase nào được đọc, sửa, xóa hoặc di chuyển.
- Chưa triển khai Cloud Functions.
- Chưa bật GitHub Pages hoặc public ứng dụng.


## Cập nhật bổ sung ngày 21/12/2026

- `teacherStudents` đã có cursor phân trang, không còn giới hạn quét cố định 200 hồ sơ cho toàn bộ danh sách.
- `teacherQuizzes` chỉ trả metadata đề do giáo viên sở hữu, không truy vấn answer key; hỗ trợ cursor và lọc theo lớp.
- Frontend có transport adapters cho lớp, chuyển học sinh, danh sách học sinh và danh sách đề; chưa nối màn hình và không bật cờ migration.
- Tài khoản đăng nhập mẫu hard-code đã được gỡ khỏi frontend. Dữ liệu quiz/submission mẫu và schema legacy vẫn cần phân tích, migration và cô lập trước production.

## Cập nhật công cụ migration và kiểm thử Rules

- Đã bổ sung công cụ migration legacy quiz chạy dry-run mặc định. Khi được chủ dự án cho phép chạy apply, công cụ lưu bản sao đầy đủ vào `_migration_backups`, tách câu hỏi/answer key và xóa mảng câu hỏi cũ trong một batch nguyên tử. Dữ liệu không đủ trường hoặc thiếu đáp án sẽ bị bỏ qua để rà soát thủ công.
- Đã thêm unit tests cho bộ chuyển đổi dữ liệu; chưa kết nối Firebase thật và chưa chạy migration.
- Đã thêm Firestore Rules Emulator test xác nhận deny-by-default hiện tại, cùng CI setup Java/Firestore Emulator.
- Đã khai báo composite indexes cho danh sách đề và danh sách submissions có bộ lọc; cấu hình nằm trong `firestore.indexes.json`.
- Sửa phân trang danh sách học sinh để tiếp tục quét qua các trang 200 hồ sơ, trả cursor ở hồ sơ cuối cùng đã trả về và không làm mất bản ghi khi giới hạn trang nhỏ hơn số hồ sơ trong một batch.
- API submissions chỉ trả các trường review đã chuẩn hóa (`questionId`, `selected`, `correct`), tránh trả thêm thuộc tính không mong muốn từ dữ liệu cũ.

## API dành cho học sinh

- Bổ sung `studentQuizzes` để liệt kê metadata đề đã xuất bản chỉ trong lớp/giáo viên gắn với hồ sơ học sinh; không trả câu hỏi hoặc đáp án.
- Bổ sung `studentSubmissions` để học sinh chỉ xem kết quả thuộc UID của chính mình; review được lọc về ba trường an toàn.
- Đã khai báo composite indexes tương ứng; frontend có transport adapters nhưng chưa nối UI.
