# Bản đồ chuyển frontend sang Firebase Spark

Ngày: 21/12/2026  
Nhánh: `work/spark-client-architecture`

## Mục đích

Ghi lại các điểm nối thực tế trong `index.html` trước khi thay đổi luồng dữ liệu. Đây là tài liệu triển khai, không phải xác nhận website đã hoạt động.

## Những gì đã xác minh trong mã

- Frontend dùng Firebase compat SDK: `firebase.auth()` và `firebase.firestore()`.
- Đăng nhập giáo viên/học sinh đã dùng Firebase Authentication, sau đó đọc `users/{uid}` và kiểm tra `role` + `status == active`.
- Đăng ký học sinh công khai đang bị chặn.
- Tạo tài khoản giáo viên/học sinh đang phụ thuộc Cloud Functions; không thể chuyển thao tác này sang client mà vẫn giữ an toàn vai trò.
- `loadTeacherCloudData()` hiện chỉ tải dữ liệu qua Functions khi cờ server bật; nếu không, nó xóa dữ liệu nghiệp vụ trong state.
- `loadStudentCloudData()` cũng chưa có truy vấn Firestore client tương ứng.
- `syncTeacherQuizToCloud()` cố ý từ chối ghi đề khi không có backend vì không được phép ghi đề chứa đáp án vào collection công khai.
- `SPARK_ONLY_PUBLIC_MODE` vẫn khóa giao diện; không được đổi cờ trước khi thay xong các luồng dữ liệu.

## Ánh xạ truy vấn Firestore Spark dự kiến

Mọi truy vấn phải thêm điều kiện để Firestore Rules có thể chứng minh quyền truy cập. Không tải toàn bộ collection rồi lọc ở JavaScript.

| Màn hình / vai trò | Đường dẫn | Điều kiện truy vấn bắt buộc |
|---|---|---|
| Giáo viên – lớp | `categories` | `ownerUid == uid đang đăng nhập` |
| Giáo viên – học sinh | `users` | `role == student`, `status == active`, `teacherUid == uid`, `createdBy == uid` |
| Giáo viên – đề | `quizzes` | `teacherUid == uid` |
| Giáo viên – bài nộp | `submissions` | `teacherUid == uid` |
| Giáo viên – tài liệu | `class_materials` | `teacherUid == uid` |
| Học sinh – lớp | `categories/{classId}` | Đọc đúng document ID trong hồ sơ đã được cấp |
| Học sinh – đề | `quizzes` | `published == true`, `schemaVersion == 2`, `categoryId == profile.classId`, `teacherUid == profile.teacherUid` |
| Học sinh – câu hỏi | `quizzes/{quizId}/questions` | Chỉ đọc đề đã xuất bản thuộc lớp được phân công |
| Học sinh – đáp án luyện tập | `answer_keys/{quizId}/items` | Chỉ đọc đề thuộc lớp được phân công; đáp án không được coi là bí mật |
| Học sinh – bài nộp | `submissions` | `studentUid == uid đang đăng nhập` |
| Học sinh – tài liệu | `class_materials` | `classId == profile.classId` và `teacherUid == profile.teacherUid` |

Các truy vấn collection cần được thử bằng Emulator cùng Rules; điều kiện lọc ở giao diện không thay thế Rules.

## Những luồng không thể làm an toàn chỉ bằng trình duyệt

1. Tạo tài khoản Auth và hồ sơ role teacher/student.
2. Đổi role, khóa/mở tài khoản, chuyển học sinh sang lớp khác.
3. Chấm điểm có giá trị chính thức hoặc giữ kín đáp án trước học sinh.

Với phương án Spark-only, chủ dự án phải cấp tài khoản và hồ sơ ban đầu bằng Firebase Console. Không thêm nút tự đăng ký, không cho client ghi `users`, không nhúng thông tin quản trị vào website.

## Thứ tự triển khai frontend

- [ ] Viết lớp truy cập Firestore compat có kiểm tra phiên Firebase Auth.
- [ ] Chuyển đọc lớp, học sinh, đề, bài nộp và tài liệu sang các truy vấn có ràng buộc ở trên.
- [ ] Tạo lớp: chỉ cho giáo viên đã đăng nhập, ghi `ownerUid` và `createdBy` từ UID phiên Auth; không nhận UID tùy ý từ form.
- [ ] Tạo đề: ghi metadata ở `quizzes/{quizId}`, câu hỏi không có trường đáp án ở subcollection `questions`, đáp án luyện tập ở `answer_keys/{quizId}/items`.
- [ ] Nộp bài: chỉ tạo document mới, UID lấy từ phiên Auth; điểm được ghi nhận là điểm luyện tập do client tính.
- [ ] Tắt hoặc loại bỏ các nhánh gọi Cloud Functions khỏi giao diện Spark; giữ các cờ Functions false.
- [ ] Viết kiểm thử frontend/Firestore Emulator cho từng truy vấn và thao tác ghi.
- [ ] Chỉ gỡ holding mode sau khi tất cả bước trên và kiểm thử trình duyệt đạt.

## Các giới hạn cần giữ nguyên

- Không thay `firestore.rules` đang hoạt động bằng Rules ứng viên ở giai đoạn này.
- Không bật Blaze, Cloud Billing, Cloud Functions hay dịch vụ trả phí.
- Không đưa đáp án vào document đề/câu hỏi công khai.
- Không dùng dữ liệu localStorage làm nguồn xác thực hoặc kết quả chính thức.
- Không deploy website hoặc Rules chỉ dựa trên kiểm thử tĩnh/Emulator.


## Đối chiếu backend hiện tại với giới hạn Spark-only

Rà soát thêm các endpoint hiện có trong `functions/index.js` xác nhận:

- `createTeacherQuiz` tách câu hỏi công khai vào `quizzes/{quizId}/questions` và đáp án/giải thích vào `answer_keys/{quizId}/items`.
- `getStudentQuiz` là luồng backend lấy đề cho học sinh; `submitStudentQuiz` đọc answer key và tự chấm trước khi ghi bài nộp.
- `teacherSubmissions` và `studentSubmissions` là luồng đọc kết quả hiện có.
- Đây là ranh giới bảo mật quan trọng: khi bỏ Functions, trình duyệt học sinh cần được cấp quyền đọc answer key để tự chấm; người dùng có thể xem đáp án và tự sửa điểm trước khi nộp. Vì vậy không được quảng bá điểm Spark-only là điểm thi chính thức hoặc cam kết giữ bí mật đáp án.
- Chưa thể bật lại toàn bộ màn hình cũ bằng cách đổi một cờ. Cần viết lại luồng tải đề, làm bài, nộp bài, xem kết quả và giao diện thông báo rõ chế độ luyện tập.



## Tiến độ chuyển đổi — lát 1: lớp của giáo viên

Đã thêm implementation đầu tiên vào `index.html` trên nhánh thử nghiệm:

- Đọc `categories` bằng truy vấn `where("ownerUid", "==", auth.uid)`; không tải toàn bộ collection rồi lọc ở trình duyệt.
- Tạo lớp bằng Firestore client SDK; UID chủ sở hữu và người tạo lấy trực tiếp từ Firebase Auth, không lấy từ form.
- Sửa lớp bằng `update()` trên document đã chọn; Rules giữ nguyên `ownerUid` và `createdBy`.
- Danh sách lớp được tải riêng; các dữ liệu học sinh/đề/bài nộp/tài liệu vẫn chưa bật.
- Không hỗ trợ xóa lớp ở Spark client vì Rules hiện cấm xóa để tránh xóa nhầm lịch sử; chỉ xem xét bổ sung quy trình xóa có kiểm tra quan hệ dữ liệu sau này.
- Holding mode vẫn bật; lát code này chưa làm website công khai hoặc đọc/ghi Firebase production.

Rules ứng viên bổ sung allowlist trường cho document lớp và Emulator test từ chối trường thừa như `isAdmin`. Cần CI xác nhận sau commit mới nhất trước khi triển khai lát tiếp theo.


## Lát 2: danh sách học sinh của giáo viên

Đã thêm truy vấn hồ sơ học sinh trên Firebase Spark:

- Chỉ truy vấn `users` với đủ bốn điều kiện Rules yêu cầu: `role == student`, `status == active`, `teacherUid == auth.uid`, `createdBy == auth.uid`.
- Chỉ đưa các trường cần cho giao diện vào state: UID, username, tên hiển thị, classId và createdBy.
- Không lấy mật khẩu, email hay thông tin xác thực từ hồ sơ.
- Loader tải lớp và học sinh song song; các chức năng tạo tài khoản, chuyển lớp và chỉnh sửa hồ sơ vẫn bị khóa vì client không được ghi `users`.
- Không bật giao diện công khai; không thay Rules production. CI cần xác nhận các thay đổi mới.


### Lát 2b: giao diện chỉ xem khi chưa có backend tin cậy

- Trong chế độ Spark-only, cột thao tác của danh sách học sinh hiển thị trạng thái "Chỉ xem" thay vì dropdown chuyển lớp.
- Khi luồng backend được bật ở một bản triển khai có kiểm thử riêng, dropdown cũ mới xuất hiện.
- Việc chuyển lớp vẫn cần cập nhật hồ sơ `users` bằng quyền quản trị tin cậy; Firestore Rules tiếp tục từ chối client ghi hồ sơ.
