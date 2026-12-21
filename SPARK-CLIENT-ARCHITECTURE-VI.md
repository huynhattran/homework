# Kiến trúc EduQuiz Pro — Firebase Spark-only

Ngày rà soát: 21/12/2026

## Mục tiêu và giới hạn

- Hosting tĩnh GitHub Pages + Firebase Authentication + Cloud Firestore Spark.
- Không bật Blaze/Cloud Billing, không triển khai Cloud Functions hoặc Firebase Storage.
- Dùng cho nhóm nhỏ, bài tập luyện tập. Điểm do trình duyệt tính chỉ mang tính tham khảo.
- Không cam kết bí mật answer key sau khi gửi tới trình duyệt học sinh.

## Trạng thái triển khai

Kiến trúc Spark client đã được hợp nhất vào `main` qua PR #6 và đang được phục vụ trên GitHub Pages:
- Firebase Auth khôi phục phiên; đọc `users/{uid}`; chỉ chấp nhận hồ sơ active có role admin/teacher/student.
- Sai role, thiếu hồ sơ hoặc hồ sơ không active dẫn tới đăng xuất Firebase Auth.
- Firestore candidate Rules nằm ở `firestore.spark.rules`; client không thể ghi hồ sơ hoặc tự cấp role.
- Admin chỉ đọc; giáo viên thao tác trong lớp sở hữu; học sinh chỉ đọc dữ liệu lớp được gán.
- Luồng Spark cho lớp, học sinh, đề luyện tập, câu hỏi, answer key luyện tập, bài nộp và tài liệu metadata đã được nối.
- Các cờ server/Functions vẫn false; không cần bật Blaze.

## Schema và chính sách bảo mật

### users/{uid}
Hồ sơ được chủ dự án tạo thủ công trong Firebase Console. Client chỉ đọc hồ sơ; không được create/update/delete. Học sinh có classId, teacherUid và createdBy do chủ dự án thiết lập.

### categories/{classId}
Giáo viên chỉ tạo/sửa lớp có ownerUid bằng UID Auth của mình. Học sinh chỉ đọc lớp trong hồ sơ đã cấp.

### quizzes/{quizId} và questions
Metadata đề gắn teacherUid/ownerUid/categoryId. Câu hỏi công khai chỉ có text/options/image/order; không có answer, correctAnswer hoặc explanation. Học sinh chỉ đọc đề published, schemaVersion 2, đúng classId và teacherUid.

### answer_keys/{quizId}/items
Answer key được tách khỏi câu hỏi, nhưng học sinh đúng lớp được đọc để tự chấm. Vì vậy không được coi đáp án là bí mật.

### submissions/{submissionId}
Học sinh chỉ tạo bài nộp cho UID/lớp của chính mình; bài nộp immutable. Điểm do client tính có thể bị sửa, chỉ dùng luyện tập.

## Kiểm thử

CI run #604 và CI run #607 đều thành công trên nhánh phát triển trước khi merge; sau merge, GitHub Pages deploy workflow #2 cũng thành công và xác minh HTML production. CI #604 gồm unit tests, audit, Firestore Rules Emulator, Spark candidate Rules Emulator, Functions integration, JavaScript guard, Playwright smoke và browser E2E Auth/Firestore Emulator. E2E hiện kiểm tra Admin active login và từ chối tài khoản student ở màn hình Admin.

## Giới hạn trước phát hành

- Website đã được phát hành: https://huynhattran.github.io/homework/.
- Theo xác nhận trước đây của chủ dự án, Email/Password đã bật và `huynhattran.github.io` đã được thêm vào Firebase Authentication Authorized domains; trợ lý chưa có quyền Firebase Console để xác minh độc lập.
- `firebase.json` trỏ `firestore.spark.rules`; chưa có xác minh độc lập rằng nội dung này đang được publish trên Firebase project thật.
- Cần chạy thử đăng nhập và các thao tác teacher/student với tài khoản thử nghiệm trên Firebase project thật; Emulator không thay thế bước này.
- Không dùng Spark-only cho kỳ thi cần bảo mật đáp án hoặc điểm chính thức. Xem `PART-4-FIREBASE-PRODUCTION-CHECKLIST-VI.md`.
