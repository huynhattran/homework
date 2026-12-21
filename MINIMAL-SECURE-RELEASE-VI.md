# Kế hoạch phát hành tối giản nhưng an toàn

## Mục tiêu

Phục vụ một nhóm nhỏ bằng GitHub Pages + Firebase hiện có, không triển khai các thành phần vận hành chưa cần thiết. Ưu tiên bảo vệ hồ sơ học sinh, phân quyền giáo viên/học sinh và đáp án đề thi.

## Kiến trúc tối thiểu được chọn

- **Frontend:** GitHub Pages, chỉ phục vụ giao diện tĩnh từ `index.html`.
- **Đăng nhập:** Firebase Authentication.
- **Dữ liệu:** Cloud Firestore.
- **Backend tin cậy:** Firebase Cloud Functions v2 cho mọi thao tác đặc quyền và toàn bộ luồng bài thi có đáp án.
- **Firestore Rules:** giữ deny-by-default; client chỉ được đọc hồ sơ của chính mình. Không mở public read/write để né lỗi giao diện.
- **Rate limit:** giữ giới hạn theo UID/endpoint hiện có.
- **App Check / reCAPTCHA Enterprise:** hoãn ở đợt đầu; đây là lớp phòng vệ bổ sung, không thay thế xác thực và phân quyền. Không bật `ENFORCE_APP_CHECK` khi chưa cấu hình site key và kiểm thử.
- **Firestore TTL:** hoãn; TTL chỉ dọn document rate-limit cũ, không quyết định quyền truy cập hay việc chặn request. Có thể bật sau nếu cần dọn dữ liệu tự động.

## Những điều bắt buộc trước khi dùng dữ liệu học sinh thật

1. Chủ dự án/người lớn có trách nhiệm xem xét điều kiện Cloud Billing của Cloud Functions và chi phí có thể phát sinh. Không bật billing nếu chưa được xem xét và chấp thuận.
2. Xác nhận region Firestore và cấu hình Functions cùng region.
3. Triển khai Functions cần thiết cho các luồng thực sự sử dụng. Không triển khai Storage/upload tệp ở đợt đầu.
4. Chạy migration quiz ở chế độ dry-run, kiểm tra báo cáo và tạo backup trước khi quyết định apply. Không cho học sinh đọc đề legacy còn nhúng đáp án.
5. Hoàn tất nối giao diện vào server adapters; không dùng localStorage hoặc logic chấm điểm phía trình duyệt làm nguồn dữ liệu chính thức.
6. Kiểm thử bằng tài khoản thử nghiệm riêng: admin, giáo viên A, giáo viên B, học sinh A, học sinh B.
7. Kiểm tra chéo quyền: giáo viên không xem lớp/đề/kết quả của giáo viên khác; học sinh không xem hồ sơ hoặc bài làm của học sinh khác; học sinh không nhận answer key trước khi nộp.
8. Chỉ bật các feature flag sau khi backend đã deploy và smoke-test thành công.
9. Chỉ public GitHub Pages sau khi xác minh luồng đăng nhập, cấp tài khoản, quản lý lớp, giao đề, làm bài, nộp bài và xem kết quả.

## Phạm vi được hoãn để giảm độ phức tạp

- Firestore TTL policy cho `_rate_limits.expiresAt`.
- reCAPTCHA Enterprise và App Check enforcement.
- Firebase Storage và upload tệp đính kèm.
- Hệ thống chống lạm dụng theo IP/toàn cục nâng cao.
- Các cảnh báo vận hành nâng cao; trước khi mở rộng người dùng cần bổ sung giám sát lỗi, quota và chi phí.

## Giới hạn cần hiểu rõ

- Cloud Functions vẫn là thành phần bắt buộc nếu cần bảo vệ đáp án và chấm điểm đáng tin cậy ở phía máy chủ. GitHub Pages không chạy backend.
- Cloud Functions deployment có thể yêu cầu Blaze/Cloud Billing. Quy mô nhỏ không bảo đảm không phát sinh chi phí.
- Không triển khai Functions hoặc bật billing trong phạm vi thay đổi GitHub này.
- Không merge PR hoặc public website trước khi các bước kiểm thử và rà soát dữ liệu legacy hoàn tất.

## Trạng thái ban đầu

- PR backend #2 đã có Functions, Firestore Rules deny-by-default, rate limiting và emulator/integration tests; CI đã pass ở commit được ghi trong PR.
- Các feature flags frontend hiện vẫn tắt: `USE_SERVER_ACCOUNT_PROVISIONING`, `USE_SERVER_QUIZ_FLOW`, `USE_SERVER_DATA_FLOW`.
- Functions chưa deploy; dữ liệu Firebase thật chưa migration; smoke-test production/staging chưa thực hiện.
