# Lát 3 — chuyển dữ liệu đề trắc nghiệm sang Spark

Ngày: 21/12/2026  
Nhánh: `work/spark-client-architecture`

## Phạm vi đã đối chiếu

Đối chiếu trực tiếp `functions/index.js`:

- `quizzes/{quizId}` lưu metadata: `id`, `title`, `categoryId`, `duration`, `teacherUid`, `ownerUid`, `published`, `questionCount`, `subject`, `shuffleQuestions`, `shuffleOptions`, `schemaVersion: 2`, `hasAttempts`, timestamps.
- `quizzes/{quizId}/questions/{questionId}` lưu `publicData`; không được có `answer`, `correctAnswer` hoặc `explanation`.
- `answer_keys/{quizId}/items/{questionId}` lưu `answer` và `explanation`.
- Luồng backend tạo đề kiểm tra quyền sở hữu lớp trước khi ghi; frontend Spark phải giữ điều kiện tương đương và không được tin UID lấy từ form.

## Quyết định bảo mật cho Spark-only

- Chỉ là bài luyện tập; học sinh được phân công có thể đọc answer key nên đáp án không thể được coi là bí mật.
- Điểm tự chấm ở trình duyệt chỉ mang tính tham khảo, không dùng cho kỳ thi hoặc kết quả chính thức.
- Không đọc hoặc tự động chuyển đổi đề legacy có mảng câu hỏi chứa đáp án.
- Không mở quyền đọc toàn bộ `quizzes`, `questions` hoặc `answer_keys`.
- Không bật luồng học sinh cho tới khi Rules Emulator chứng minh truy vấn đề đã xuất bản được giới hạn theo `classId` và `teacherUid`.
- Tài liệu này không thay đổi Rules production, không đọc/ghi Firebase production và không bật holding mode.

## Trình tự triển khai kỹ thuật

1. Đọc metadata giáo viên bằng truy vấn `teacherUid == auth.uid`; học sinh chỉ truy vấn `published == true`, `schemaVersion == 2`, `categoryId == profile.classId`, `teacherUid == profile.teacherUid`.
2. Đọc câu hỏi từ subcollection; xác thực document không chứa trường đáp án trước khi đưa vào state.
3. Giáo viên ghi metadata và câu hỏi công khai; answer key được ghi riêng. UID chủ sở hữu lấy từ Firebase Auth.
4. Học sinh chỉ đọc answer key sau khi Rules kiểm tra đề đã xuất bản và đúng lớp được phân công.
5. Chỉ sau khi các thao tác trên có Emulator tests mới nối UI và xem xét bỏ holding mode.

## Chưa được thực hiện

- Chưa thêm các thao tác đọc/ghi đề vào giao diện Spark.
- Chưa bật quyền truy cập đề cho người dùng thật.
- Chưa chạy kiểm thử trình duyệt hoặc kiểm thử Firebase production.
- CI của commit gần nhất đang chạy; cần đợi kết quả trước khi tiếp tục nối frontend.
