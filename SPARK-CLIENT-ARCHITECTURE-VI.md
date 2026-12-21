# Kiến trúc Spark-only cho EduQuiz Pro

Ngày: 21/12/2026

## Mục tiêu và giới hạn cố định

- Hosting tĩnh bằng GitHub Pages.
- Firebase Authentication + Cloud Firestore trên gói Spark.
- Không Cloud Functions, không Blaze, không Cloud Billing, không dịch vụ trả phí.
- Không công khai quyền Firestore đại trà.
- Dùng cho nhóm nhỏ và bài tập luyện tập; điểm do trình duyệt tính chỉ mang tính tham khảo.
- Không dùng mô hình này cho kỳ thi cần bảo mật đáp án hoặc điểm có giá trị chính thức.

## Kết luận rà soát mã nguồn hiện tại

Bản hiện tại chưa thể bật giao diện chỉ bằng cách đổi `SPARK_ONLY_PUBLIC_MODE` thành `false`:

1. Đăng nhập đọc hồ sơ `users/{uid}`, nhưng hiện không có luồng tự tạo hồ sơ an toàn phía client.
2. Tạo tài khoản và gán vai trò hiện phụ thuộc Admin SDK trong Cloud Functions.
3. Tạo/sửa lớp, chuyển học sinh, lưu đề, nộp bài và đọc dữ liệu hiện phụ thuộc backend hoặc đang bị Firestore Rules chặn.
4. Mảng câu hỏi legacy có thể chứa đáp án; không thể cấp quyền đọc cho học sinh trước khi tách dữ liệu.
5. Rules hiện tại chỉ cho người dùng đọc hồ sơ của chính mình và từ chối mọi collection nghiệp vụ. Đây là trạng thái an toàn, cần giữ cho tới khi có rules và emulator tests thay thế.

Vì vậy, bật các cờ server hoặc mở quyền đọc/ghi sẽ làm ứng dụng lỗi hoặc tạo lỗ hổng. Không thực hiện cách đó.

## Mô hình tài khoản khả thi khi không có Functions

Không có backend tin cậy để tạo tài khoản và cấp role. Với nhóm nhỏ, phương án Spark-only an toàn hơn là chủ dự án tạo trước tài khoản Firebase Authentication và hồ sơ Firestore tương ứng bằng Firebase Console:

- Giáo viên: hồ sơ `role: "teacher"`, `status: "active"`, `uid` trùng UID Auth.
- Học sinh: hồ sơ `role: "student"`, `status: "active"`, có `classId`, `teacherUid`, `createdBy`.
- Không cung cấp chức năng đăng ký công khai hoặc tự đổi role.
- Không chia sẻ tài khoản quản trị hoặc thông tin đăng nhập.

Nếu không thể có người quản lý đáng tin cậy tạo hồ sơ ban đầu, không thể triển khai phân quyền giáo viên/học sinh an toàn chỉ bằng frontend.

## Schema đích đề xuất

### `users/{uid}`

Các trường do chủ dự án thiết lập, không cho client tự tạo hoặc sửa role:
- `uid`, `role`, `status`, `name`, `username`
- Học sinh: `classId`, `teacherUid`, `createdBy`

### `categories/{classId}`

- `name`, `icon`, `ownerUid`, `createdBy`
- Giáo viên chỉ được tạo/sửa/xóa lớp có `ownerUid == request.auth.uid`.
- Học sinh chỉ đọc lớp được gán trong hồ sơ của chính mình.

### `quizzes/{quizId}`

- Metadata: `title`, `categoryId`, `teacherUid`, `ownerUid`, `published`, `duration`, `questionCount`, `schemaVersion`.
- Câu hỏi chỉ chứa nội dung và lựa chọn, không chứa đáp án trong bản lưu công khai.
- Giáo viên chỉ được quản lý đề thuộc lớp mình sở hữu.
- Học sinh chỉ đọc đề đã xuất bản có `categoryId` và `teacherUid` khớp hồ sơ của mình.

### `submissions/{submissionId}`

- `studentUid`, `teacherUid`, `categoryId`, `quizId`, `userAnswers`, `score`, `submittedAt`.
- Học sinh chỉ tạo/đọc bài nộp có `studentUid == request.auth.uid`.
- Giáo viên chỉ đọc bài nộp thuộc lớp/đề của mình.
- Vì client tự chấm và tự gửi điểm, học sinh có thể sửa điểm trước khi gửi; không coi đây là kết quả chính thức.

## Chính sách đáp án

Có hai lựa chọn, không thể đồng thời đạt cả hai trong mô hình client-only:

- Nếu gửi đáp án xuống trình duyệt để tự chấm, người dùng có kỹ năng kỹ thuật có thể xem đáp án. Chỉ phù hợp bài luyện tập.
- Nếu giữ đáp án bí mật, cần backend tin cậy để chấm và trả kết quả. Cloud Functions không nằm trong lựa chọn Spark-only hiện tại.

Theo quyết định hiện tại, bản Spark-only chỉ được xem là công cụ luyện tập, không cam kết bí mật đáp án.

## Trình tự triển khai bắt buộc

1. Viết Firestore Rules theo schema trên, không cho client ghi hồ sơ người dùng hoặc đổi role.
2. Viết Firebase Emulator tests cho giáo viên A/B, học sinh A/B, người chưa đăng nhập; kiểm tra truy cập chéo lớp và sửa role.
3. Chuyển frontend khỏi chế độ holding nhưng giữ các cờ Cloud Functions ở false.
4. Thay luồng lớp/đề/bài nộp bằng Firestore client SDK, bảo đảm mọi truy vấn đáp ứng điều kiện Rules.
5. Tách dữ liệu legacy; không tự động mở quyền đọc dữ liệu cũ có thể chứa đáp án.
6. Chạy CI, kiểm thử trên project thử nghiệm và chỉ sau đó mới xem xét triển khai Rules.
7. Chỉ phát hành khi chủ dự án đã tạo tài khoản thử nghiệm và xác nhận các màn hình chính.

## Trạng thái hiện tại

Tài liệu này chỉ chốt kiến trúc và các giới hạn. Không thay đổi Firestore Rules, không đọc/ghi dữ liệu Firebase, không tạo tài khoản, không triển khai và không bật website. Bản holding an toàn vẫn được giữ nguyên cho tới khi các bước kiểm thử hoàn tất.
