# Chuyển đề trắc nghiệm sang Firebase Spark — trạng thái hiện tại

Ngày rà soát: 21/12/2026  
Nhánh: `work/spark-client-architecture`

## Schema đang sử dụng

- `quizzes/{quizId}`: metadata đề, classId/categoryId, teacherUid, ownerUid, published, duration, questionCount, schemaVersion, trạng thái Spark.
- `quizzes/{quizId}/questions/{questionId}`: chỉ text, options, image và order; không chứa answer/correctAnswer/explanation.
- `answer_keys/{quizId}/items/{questionId}`: answer và explanation cho bài luyện tập.

## Luồng Spark đã nối

- Giáo viên tạo metadata ở trạng thái chưa xuất bản, lưu câu hỏi công khai và answer key tách riêng, sau đó xuất bản.
- Học sinh đúng lớp đọc đề đã xuất bản, câu hỏi và answer key để tự chấm luyện tập.
- Bài nộp được ghi immutable; điểm do client tính chỉ mang tính tham khảo.
- Đề đã xuất bản không cho sửa/xóa từ giao diện.
- Rules khóa quyền ghi câu hỏi/answer key sau xuất bản và giới hạn đọc theo lớp/giáo viên.

## Giới hạn

- Answer key được học sinh tải về trình duyệt nên không thể coi là bí mật.
- Client có thể sửa điểm trước khi nộp; không dùng cho kỳ thi hoặc điểm chính thức.
- Không tự động chuyển đổi đề legacy nếu chưa xác minh vị trí đáp án.
- Không mở quyền đọc collection rộng để hỗ trợ dữ liệu legacy.

## Kiểm thử và phát hành

CI run #604 thành công, bao gồm Spark candidate Rules Emulator và browser E2E Auth/Firestore Emulator. E2E hiện chưa bao phủ mọi thao tác teacher/student trên Firebase project thật.

PR #6 vẫn draft và chưa merge. Không thay production Firestore Rules hoặc phát hành GitHub Pages cho tới khi chủ dự án xác nhận cấu hình Pages và hoàn tất kiểm thử tài khoản thử nghiệm trên Firebase project.
