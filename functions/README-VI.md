# Firebase Cloud Functions — EduQuiz Pro

Đây là backend Firebase Functions v2 cho cấp tài khoản, quản lý lớp/học sinh và luồng đề thi/chấm điểm. Backend dùng Firebase Admin SDK; mọi quyền được kiểm tra ở máy chủ. Không có service-account JSON trong repository.

## Functions

- `health` — GET, kiểm tra kết nối Firestore.
- `usernameToEmail` — POST JSON `{"username":"..." }`, trả về email nội bộ xác định từ username; không kiểm tra tài khoản có tồn tại.
- `createManagedUser` — POST JSON, yêu cầu Firebase ID token trong header Bearer. Admin chỉ tạo giáo viên; giáo viên chỉ tạo học sinh thuộc lớp do chính giáo viên sở hữu.

Schema hồ sơ mới ghi cả `name` và `fullName` để tương thích hai phiên bản giao diện/backend đã tồn tại. Email nội bộ thống nhất với frontend hiện tại: `username@accounts.eduquiz.local`. Mật khẩu mới tối thiểu 8 ký tự.

## Triển khai

**Điều kiện quan trọng:** Firebase Cloud Functions yêu cầu project dùng gói Blaze có liên kết Cloud Billing. Đây là gói trả theo mức sử dụng; có hạn mức miễn phí nhưng vẫn có thể phát sinh phí khi vượt hạn mức hoặc từ tài nguyên triển khai. Trước khi bật billing, cần có người lớn/chủ tài khoản dự án xem xét, đặt ngân sách và giới hạn chi tiêu. Không bật billing chỉ để thử nếu chưa hiểu các khoản phí.

1. Kiểm tra Firestore database region trong Firebase Console. Mặc định code dùng `us-central1`; nếu Firestore ở region khác, sửa `REGION` trong `functions/index.js` trước khi deploy để giảm độ trễ và tránh đặt function sai vùng.
2. Cài Firebase CLI và đăng nhập bằng tài khoản có quyền triển khai project.
3. Từ thư mục gốc repository, chạy:
   ```bash
   firebase use eduquiz-bef6d
   cd functions
   npm install
   npm test
   cd ..
   firebase deploy --only firestore:indexes,functions
   ```
4. Lệnh trên triển khai composite indexes cần cho API; Firestore Rules hiện tại vẫn deny-by-default và không được nới quyền để làm giao diện hoạt động. Không tạo hoặc commit service-account JSON. Firebase CLI sử dụng thông tin xác thực của người triển khai; runtime Functions dùng service identity của Google.
5. Sau deploy, kiểm tra URL Functions hiển thị trong Firebase Console/CLI. Frontend đã có adapter gọi `createManagedUser`; đặt `FIREBASE_FUNCTIONS_REGION` trong `index.html` trùng region triển khai. Chỉ bật `USE_SERVER_ACCOUNT_PROVISIONING = true` sau khi endpoint được kiểm tra bằng tài khoản Admin và giáo viên thử nghiệm. Mặc định hiện tại vẫn là `false` để không làm hỏng luồng tạo tài khoản đang dùng trước khi backend sẵn sàng.

## Bảo mật và giới hạn hiện tại

- Firestore Rules vẫn deny-by-default; Admin SDK bypass Rules, do đó mọi endpoint bắt buộc tự kiểm tra ID token, trạng thái tài khoản, vai trò và quyền sở hữu lớp.
- Endpoint tạo tài khoản kiểm tra role, quyền sở hữu lớp và username reservation. Các endpoint đã xác thực đều đi qua lớp bảo vệ request; rate limit theo UID/endpoint được lưu trong Firestore. `ENFORCE_APP_CHECK=true` bật xác minh Firebase App Check (mặc định tắt cho tới khi cấu hình App Check cho ứng dụng). `changeOwnPassword` hỗ trợ đổi mật khẩu bắt buộc. CI chạy unit tests, Firestore Rules Emulator và Functions integration tests. Rate limit hiện không phải giới hạn theo IP; cần theo dõi và điều chỉnh ngưỡng khi vận hành.
- Chỉ cho phép origin GitHub Pages của repository và localhost phục vụ kiểm thử; nếu dùng domain riêng, thêm origin chính xác vào allowlist.
- Frontend đã nạp Firebase App Check compat SDK. Sau khi đăng ký ứng dụng web với reCAPTCHA Enterprise trong Firebase Console, chủ dự án điền public site key vào meta `firebase-app-check-site-key` trong `index.html`; cả `callQuizFunction` và `createManagedUserViaFunction` sẽ tự lấy token và gửi header `X-Firebase-AppCheck`. Không bật `ENFORCE_APP_CHECK=true` trước khi đã cấu hình key, deploy frontend tương ứng và kiểm tra token/metrics trên môi trường thử nghiệm.
- Rate-limit integration test xác nhận endpoint `startStudentQuiz` từ chối request vượt ngưỡng 8 request trong cửa sổ phút bằng HTTP 429. Mỗi endpoint truyền tên function tường minh vào lớp xác thực để bucket hoạt động nhất quán giữa Emulator và Cloud Run. Bộ giới hạn hiện theo UID/endpoint, không thay thế WAF/IP/global abuse protection. Document trong `_rate_limits` có trường `expiresAt`; chủ dự án cần bật Firestore TTL cho collection group `_rate_limits`, field `expiresAt`, rồi xác minh document cũ được dọn tự động. TTL chỉ dọn dữ liệu, không phải cơ chế thực thi rate limit.
- Frontend đã chuẩn bị adapter cho cả hai luồng cấp tài khoản (Admin tạo giáo viên; giáo viên tạo học sinh), đồng bộ mức mật khẩu tối thiểu 8 ký tự và kiểm tra cú pháp JavaScript trong CI. Cờ `USE_SERVER_ACCOUNT_PROVISIONING` đang tắt; khi tắt, giao diện chủ động khóa thao tác tạo tài khoản và không fallback sang cấp tài khoản từ trình duyệt. Các tài khoản hiện có vẫn có thể đăng nhập theo hồ sơ Firebase đã được cấp trước đó. Chỉ bật cờ sau khi Functions đã deploy và smoke-test đầy đủ luồng Admin tạo giáo viên, giáo viên tạo học sinh và đổi mật khẩu lần đầu.
- Backend đã có API nền tảng cho quản lý lớp, danh sách học sinh, danh sách đề, tạo đề, phân phối câu hỏi, phiên thi và chấm điểm. Frontend đã nối transport adapters có điều kiện vào các luồng màn hình chính; feature flags vẫn tắt cho tới khi Functions được triển khai và smoke-test. Rà soát `index.html` xác nhận Firestore trực tiếp từ trình duyệt chỉ đọc hồ sơ `users/{uid}` của chính người đăng nhập; không mở quyền Firestore công khai để làm giao diện hoạt động.



## API đề thi và chấm điểm phía máy chủ (đã có frontend adapter; chưa deploy)

- `POST /createTeacherQuiz`: giáo viên đã xác thực gửi `title`, `categoryId`, `duration` và mảng `questions`. Backend xác minh lớp thuộc giáo viên, kiểm tra 1–100 câu, bốn lựa chọn A–D và đáp án hợp lệ.
- Metadata đề thi lưu tại `quizzes/{quizId}`; câu hỏi công khai lưu tại `quizzes/{quizId}/questions/{questionId}`; đáp án và giải thích lưu riêng tại `answer_keys/{quizId}/items/{questionId}`.
- `GET /getStudentQuiz?quizId=...`: chỉ học sinh đang hoạt động thuộc đúng lớp và giáo viên của đề mới đọc được câu hỏi. Response không chứa đáp án hoặc giải thích.
- `POST /startStudentQuiz` với `{ "quizId": "..." }`: tạo phiên làm bài theo khóa duy nhất của cặp đề–học sinh, lưu UID học sinh, đề, lớp, thời điểm bắt đầu và hạn nộp bằng đồng hồ máy chủ. Gọi start lần nữa khi phiên còn hiệu lực sẽ trả lại cùng phiên để tiếp tục; không thể tạo phiên thứ hai cho cùng đề. Thời lượng lấy từ metadata đề thi.
- `POST /submitStudentQuiz`: nhận `quizId`, `attemptId` và `answers`. Backend tự đọc answer key, tính điểm theo thang 10 và ghi kết quả. Điểm và thời gian do trình duyệt gửi lên không được sử dụng. Mỗi câu trả lời phải là chuỗi rỗng hoặc A–D; câu hỏi lạ và kiểu dữ liệu không hợp lệ bị từ chối. Phiên hết hạn hoặc đã nộp bị từ chối; transaction nguyên tử đánh dấu phiên đã nộp để chặn nộp trùng.
- Kết quả trả về sau khi nộp có thông tin đúng/sai từng câu; answer key không được trả trước khi nộp.

**Giới hạn cần xử lý trước production:** giao diện đã có transport adapters có điều kiện cho các luồng chính, nhưng feature flags vẫn tắt và chưa được smoke-test trên Firebase thật; vì vậy chưa thể coi tích hợp UI/backend là hoàn tất. Mỗi học sinh chỉ có một phiên cho mỗi đề (không hỗ trợ thi lại sau khi nộp hoặc hết hạn). Rate limit đã có nhưng hiện theo UID/endpoint, chưa phải hệ thống chống lạm dụng toàn diện; App Check có thể bật bằng `ENFORCE_APP_CHECK=true` sau khi cấu hình provider và frontend gửi token hợp lệ. Emulator integration tests hiện được chạy trong CI. Backend xác thực thời lượng theo phiên và chặn nộp trùng; phiên đang chạy có thể được tiếp tục sau khi tải lại. Không dùng dữ liệu đề cũ có nhúng đáp án làm nguồn cấp trực tiếp cho học sinh.

## API danh sách học sinh (đã có frontend adapter; chưa deploy)

- `GET /teacherStudents` — yêu cầu ID token của giáo viên đang hoạt động.
- Query tùy chọn: `?classId=<id-lớp>&limit=50`; giới hạn `limit` từ 1 đến 100.
- Chỉ trả hồ sơ học sinh đang hoạt động có `teacherUid` và `createdBy` trùng UID giáo viên hiện tại. Nếu truyền `classId`, backend xác minh lớp đó thuộc giáo viên trước khi lọc.
- Chỉ trả các trường cần cho danh sách: UID, username, tên, classId và cờ yêu cầu đổi mật khẩu; không trả email nội bộ hay dữ liệu xác thực.
- Truy vấn phân trang theo document ID, mỗi trang quét tối đa 200 hồ sơ có `teacherUid` phù hợp; response trả `nextCursor` để gọi trang tiếp theo. Client cần tiếp tục phân trang cho tới khi `nextCursor` là `null`; bộ lọc lớp và trạng thái được áp dụng phía máy chủ.

## API quản lý lớp học (đã có frontend adapter; chưa deploy)

Backend hiện có thêm các endpoint sau, tất cả đều yêu cầu Firebase ID token của giáo viên đang hoạt động:

- `GET /teacherClasses`: chỉ trả các lớp có `ownerUid` bằng UID giáo viên hiện tại.
- `POST /teacherClasses` với `{ "action": "create", "name": "...", "icon": "fa-folder" }`: tạo lớp do giáo viên sở hữu.
- `POST /teacherClasses` với `{ "action": "update", "id": "...", "name": "...", "icon": "fa-folder" }`: sửa lớp do chính giáo viên sở hữu.
- `POST /teacherClasses` với `{ "action": "delete", "id": "..." }`: chỉ xóa lớp rỗng; từ chối nếu còn học sinh hoặc đề thi.
- `POST /moveStudentToClass` với `{ "studentUid": "...", "classId": "..." }`: chỉ chuyển học sinh do chính giáo viên tạo/quản lý sang lớp cũng thuộc giáo viên đó.

Các endpoint chưa deploy; frontend adapters đã nối nhưng feature flags đang tắt. CI hiện đã chạy Functions integration tests cho các luồng quyền sở hữu lớp/học sinh và thao tác xóa tài nguyên cơ bản. Trước production vẫn cần bổ sung kiểm thử các tình huống cạnh tranh/race condition và smoke-test trên project thử nghiệm. Không mở Firestore Rules để thay thế các API này.


## API danh sách đề thi của giáo viên (đã có frontend adapter; chưa deploy)

- `GET /teacherQuizzes` — yêu cầu Firebase ID token của giáo viên đang hoạt động.
- Query tùy chọn: `?classId=<id-lớp>&limit=50&cursor=<quiz-id>`; `limit` từ 1 đến 100.
- Nếu truyền `classId`, backend xác minh lớp thuộc giáo viên hiện tại trước khi truy vấn.
- Chỉ trả metadata cần cho màn hình quản lý đề: ID, tiêu đề, lớp, thời lượng, số câu, trạng thái công khai, thời điểm cập nhật và phiên bản schema. Không đọc hoặc trả nội dung answer key.
- Kết quả sắp xếp theo `updatedAt` giảm dần, có cursor phân trang. Truy vấn có thêm bộ lọc lớp có thể cần composite index Firestore; khi triển khai, tạo index theo thông báo lỗi/index link do Firestore cung cấp.

## API danh sách kết quả của giáo viên (đã có frontend adapter; chưa deploy)

- `GET /teacherSubmissions` — yêu cầu Firebase ID token của giáo viên đang hoạt động.
- Query tùy chọn: `?quizId=<id-đề>&classId=<id-lớp>&studentUid=<uid>&limit=50&cursor=<submission-id>`; `limit` từ 1 đến 100.
- Mỗi bộ lọc lớp, đề hoặc học sinh đều được kiểm tra quyền sở hữu trước khi truy vấn. Cursor cũng phải trỏ tới kết quả thuộc đúng giáo viên và khớp các bộ lọc đang dùng.
- Chỉ trả kết quả của đề do giáo viên hiện tại sở hữu: thông tin học sinh, điểm, số câu đúng/sai, thời gian làm bài, thời điểm nộp và cờ đúng/sai theo từng câu. Không trả answer key, lời giải hay nội dung xác thực.
- Truy vấn kết hợp nhiều bộ lọc có thể cần composite index Firestore. Tạo index theo link gợi ý trong lỗi Firestore khi triển khai; không nới Rules để né lỗi index.
- Endpoint chưa deploy và chưa nối giao diện. CI đã có integration tests cho phân trang roster, cursor không hợp lệ và quyền truy cập lớp khác; cần mở rộng thêm ma trận kiểm thử truy cập chéo giáo viên/lớp/đề/học sinh trước production.

## Kiểm thử Firestore Rules bằng Emulator

Đã bổ sung test Emulator cho Rules hiện tại. Test xác nhận người dùng chỉ đọc được hồ sơ của chính mình; không thể đọc hồ sơ người khác, ghi hồ sơ, hoặc truy cập lớp, đề, câu hỏi, answer key và submissions trực tiếp từ client.

Chạy tại thư mục gốc repository sau khi cài dependencies trong `functions`:

```bash
npm install --prefix functions
npm run test:rules --prefix functions
```

CI chạy cùng test với Firestore Emulator. Đây là kiểm tra cấu hình deny-by-default hiện tại, **không phải** bộ Rules production hoàn chỉnh; các luồng ứng dụng phải đi qua Cloud Functions cho tới khi có ma trận quyền mới được kiểm thử.

## Công cụ chuyển đề cũ sang schema v2

Đã thêm `functions/scripts/migrate-legacy-quizzes.mjs`. Công cụ:
- Mặc định chỉ dry-run; cần chỉ định rõ project `eduquiz-bef6d`.
- Chỉ nhận đề có metadata, chủ sở hữu, lớp, thời lượng, trạng thái công khai và toàn bộ đáp án A–D hợp lệ.
- Tạo bản sao nguyên trạng vào collection `_migration_backups`, tách câu hỏi công khai vào `quizzes/{id}/questions` và đáp án/lời giải vào `answer_keys/{id}/items`.
- Xóa mảng câu hỏi nhúng khỏi document đề trong cùng một batch nguyên tử với backup và dữ liệu mới.
- Bỏ qua dữ liệu không hợp lệ hoặc đã chuyển đổi; không tự đoán dữ liệu bị thiếu.

Chạy dry-run (chỉ đọc dữ liệu):

```bash
node functions/scripts/migrate-legacy-quizzes.mjs --project=eduquiz-bef6d
```

Chế độ ghi dữ liệu cần hai cờ khớp chính xác; chỉ chủ dự án/người được ủy quyền thực hiện sau khi đã backup và duyệt báo cáo dry-run:

```bash
node functions/scripts/migrate-legacy-quizzes.mjs --project=eduquiz-bef6d --apply --confirm-project=eduquiz-bef6d
```

Không chạy chế độ `--apply` trong CI hoặc tự động. Chưa có dữ liệu Firebase nào được đọc hoặc thay đổi trong quá trình phát triển công cụ này.

## API danh sách dành cho học sinh

- `GET /studentQuizzes?limit=50&cursor=<quiz-id>`: chỉ liệt kê metadata đề đã xuất bản thuộc lớp và giáo viên gắn với hồ sơ học sinh đang đăng nhập. Không trả câu hỏi hoặc đáp án; nội dung câu hỏi chỉ được tải qua `getStudentQuiz`, sau khi kiểm tra quyền.
- `GET /studentSubmissions?limit=50&cursor=<submission-id>`: chỉ trả kết quả của UID học sinh hiện tại, gồm điểm, số câu đúng/sai, thời gian và review đã lọc các trường cho phép.
- Frontend đã có transport adapters cho hai API này và adapter tạo đề phía giáo viên. Các adapter vẫn chưa nối vào màn hình và feature flags vẫn tắt.

**Phân biệt kết quả cũ và kết quả đã chấm phía máy chủ:** API danh sách kết quả có trường `verifiedByServer`. Chỉ kết quả có `gradingVersion: 1` và `timeTakenSource: "server-attempt-clock"` mới được đánh dấu đã xác minh bởi backend. Kết quả lịch sử được tạo từ luồng client cũ vẫn được giữ lại nhưng không được gắn nhãn đã xác minh.


## API quản lý metadata đề thi của giáo viên (đã có frontend adapter; chưa deploy)

POST /manageTeacherQuiz yêu cầu ID token của giáo viên và quizId cùng một action:
- {"action":"update","title":"...","duration":45}: cập nhật tiêu đề/thời lượng (1–300 phút).
- {"action":"publish"} hoặc {"action":"unpublish"}: thay đổi trạng thái công khai; unpublish bị từ chối nếu còn attempt đang in_progress.
- Chỉ hỗ trợ quiz schema v2 do chính giáo viên sở hữu. GET /getTeacherQuiz trả nội dung và đáp án cho đúng giáo viên sở hữu; POST /updateTeacherQuiz thay câu hỏi/answer key trong transaction.
- Chỉ cho sửa nội dung khi chưa có attempt hoặc submission; khi học sinh đầu tiên bắt đầu, nội dung bị khóa để bảo toàn lịch sử. Thời lượng cũng bị khóa sau attempt đầu tiên.
- Không hỗ trợ xóa đề; giữ lại lịch sử. Đề cũ schema v1 phải được migration trước khi dùng API này.
- Frontend đã nối API vào trình chỉnh sửa khi USE_SERVER_QUIZ_FLOW bật; chưa deploy. CI đã kiểm tra các luồng cập nhật metadata, quyền sở hữu và vòng đời phiên thi; vẫn cần smoke-test tích hợp sau khi deploy vào môi trường thử nghiệm.


## Bảo vệ API bổ sung

- Tất cả endpoint yêu cầu đăng nhập dùng giới hạn tốc độ theo UID và từng Cloud Function: mặc định 90 request/phút; cấp tài khoản, bắt đầu/nộp bài giới hạn 8 request/phút. Bộ đếm dùng một document cố định cho mỗi UID/endpoint để không tạo document mới theo từng request.
- Có thể bật xác minh Firebase App Check bằng biến môi trường ENFORCE_APP_CHECK=true. Chưa bật mặc định vì frontend chưa được cấu hình App Check provider/site key; chỉ bật sau khi cấu hình và kiểm thử token ở cả frontend lẫn Functions.
- Endpoint GET /studentClass trả thông tin lớp được phân công sau khi xác minh lớp thuộc đúng giáo viên trong hồ sơ học sinh.
- startStudentQuiz đọc đề và attempt trong cùng transaction, chỉ tạo attempt mới khi đề đang công khai. API unpublish không cho ẩn đề khi còn attempt đang in_progress; sau khi hoàn tất/expired, giáo viên có thể ẩn đề.
- Thời lượng đề được khóa sau khi học sinh đầu tiên bắt đầu attempt; thay đổi tiêu đề và trạng thái công khai vẫn được phép.
- Kết quả chấm máy chủ lưu snapshot câu hỏi và chỉ trả đáp án đúng cùng review sau khi bài đã nộp; API kết quả chỉ trả các submission thuộc người dùng/giáo viên đã xác thực.


## Đổi mật khẩu lần đầu

- Tài khoản được tạo qua createManagedUser có cờ mustChangePassword=true.
- Frontend yêu cầu người dùng đăng nhập lại mật khẩu hiện tại, xác thực lại Firebase Auth, gọi POST /changeOwnPassword sau khi reauthenticate với mật khẩu hiện tại để xóa cờ nhắc đổi mật khẩu.
- Backend kiểm tra ID token có auth_time trong 5 phút gần nhất (frontend reauthenticate bằng mật khẩu hiện tại), cập nhật password qua Firebase Admin Auth và xóa cờ mustChangePassword. Endpoint có rate limit.
- Không dùng mật khẩu lưu trong localStorage. Không bật cấp tài khoản server trước khi Functions đã deploy và luồng đổi mật khẩu đã smoke-test.


## Kiểm thử tích hợp Functions Emulator

Chạy toàn bộ unit tests, Rules Emulator và Functions/Auth/Firestore Emulator:

```bash
npm test --prefix functions
npm run test:rules --prefix functions
npm run test:functions --prefix functions
```

Integration check tạo tài khoản giả lập, seed hồ sơ/lớp, gọi HTTP Functions thật trong emulator và kiểm tra quyền sở hữu, phân tách answer key, tạo/sửa đề trước attempt, chấm điểm server-side, chặn thi lại, ẩn đề khi đang có attempt và đổi mật khẩu lần đầu. Toàn bộ dữ liệu nằm trong emulator `demo-eduquiz`; không kết nối Firebase project production.


## API bài tập/hướng dẫn của lớp

- GET /teacherMaterials?classId=...: giáo viên chỉ xem tài liệu thuộc lớp mình; bỏ classId để xem tối đa 100 mục của giáo viên.
- POST /teacherMaterials với action=create, classId, title, description, dueDate: tạo hướng dẫn văn bản. POST với action=delete và id chỉ xóa mục do chính giáo viên tạo.
- GET /studentMaterials: học sinh chỉ xem hướng dẫn thuộc đúng classId và teacherUid trong hồ sơ của mình.
- Tạo tài liệu cập nhật version trên document lớp trong transaction; không thể xóa lớp khi còn học sinh, đề thi hoặc tài liệu.
- **Chỉ hỗ trợ văn bản.** Upload tệp bị tắt cho tới khi Firebase Storage, Rules và kiểm thử tải xuống an toàn được cấu hình; không lưu dataUrl trong localStorage/Firestore.


## Dọn dữ liệu rate-limit bằng Firestore TTL

- Repo khai báo field override `collectionGroup: "_rate_limits"`, `fieldPath: "expiresAt"`, `ttl: true` trong `firestore.indexes.json`; field này không được index vì không có truy vấn theo `expiresAt`.
- Chủ dự án cần deploy cấu hình Firestore indexes/TTL sau khi review: `firebase deploy --only firestore:indexes`. Việc này thay đổi cấu hình Firestore của project thật, vì vậy không được thực hiện tự động trong giai đoạn audit.
- Sau khi deploy, kiểm tra Google Cloud Console → Databases → chọn database → Time-to-live; xác nhận collection group `_rate_limits`, field `expiresAt` có trạng thái `Active`. Có thể mất ít nhất 10 phút để policy được bật; tài liệu hết hạn thường được dọn trong vòng 24 giờ, không phải ngay lập tức.
- TTL chỉ là cơ chế dọn document cũ, không tham gia quyết định chặn request. Rate limit vẫn được kiểm tra đồng bộ trong Functions.
- Tài liệu chính thức: https://firebase.google.com/docs/firestore/ttl và https://firebase.google.com/docs/firestore/query-data/configure-indexes-json.


## Phạm vi phát hành tối giản đã chọn

Đối với đợt đầu phục vụ nhóm nhỏ, áp dụng thứ tự ưu tiên sau:

- **Bắt buộc về bảo mật:** Firebase Authentication; Cloud Functions cho thao tác đặc quyền và luồng đề thi có đáp án; Firestore Rules deny-by-default; kiểm tra vai trò/quyền sở hữu ở server; rate limit hiện có.
- **Hoãn:** Firestore TTL, App Check enforcement/reCAPTCHA Enterprise, Storage/upload, chống lạm dụng IP/toàn cục và dashboard cảnh báo nâng cao.
- Không bật `ENFORCE_APP_CHECK=true` khi chưa có site key và kiểm thử; mặc định giữ tắt.
- Không cần triển khai TTL trước đợt đầu. TTL chỉ dọn document rate-limit cũ; việc hoãn TTL không được dùng làm lý do nới Firestore Rules hoặc bỏ rate limit trong Functions.
- Không triển khai Storage hoặc lưu tệp dạng data URL trong Firestore/localStorage.
- Không bật Cloud Billing hoặc triển khai Functions nếu chủ dự án/người có trách nhiệm chưa xem xét điều kiện gói và chi phí. Đây là điểm chặn triển khai backend, không phải việc có thể thay thế bằng cách mở Firestore công khai.
- Chỉ bật feature flags sau khi Functions đã được triển khai và các smoke test phân quyền/đề thi hoàn tất. Không dùng localStorage hoặc điểm do trình duyệt tự tính làm dữ liệu kết quả chính thức.

Danh sách kiểm tra trước khi public: xác nhận Firestore region; người có trách nhiệm xem xét điều kiện Cloud Billing; dry-run và backup dữ liệu quiz cũ; triển khai Functions cần thiết; kiểm thử admin/giáo viên/học sinh với dữ liệu thử; xác minh học sinh không nhận answer key trước khi nộp; sau cùng mới bật feature flags và GitHub Pages.
