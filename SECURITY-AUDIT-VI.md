# Rà soát bảo mật giai đoạn 1

Ngày rà soát: 21/12/2026  
Nhánh: `backend/firebase-functions-foundation`

## Kết luận

**Chưa được công khai hoặc bật các feature flag production.** Nền tảng backend có các kiểm tra xác thực và phân quyền quan trọng, nhưng App Check chưa được enforce, Functions chưa deploy, dữ liệu chưa migration và chưa có smoke-test trên project thử nghiệm.

## Những gì đã xác minh

### Firestore Rules

- Người dùng đăng nhập chỉ đọc được document hồ sơ `users/{uid}` của chính mình.
- Không cho client ghi hồ sơ, kể cả tự sửa role/status.
- Client không được đọc/ghi `usernames`, lớp học, đề thi, câu hỏi, answer keys, submissions hoặc class materials.
- Bộ kiểm thử Rules Emulator seed dữ liệu thử và xác nhận các trường hợp đọc hồ sơ người khác, liệt kê hồ sơ, tự nâng quyền, truy cập chéo collection và client write đều bị từ chối.
- Đây là cấu hình đóng an toàn trong giai đoạn chuyển đổi, chưa phải Rules production mở quyền cho các luồng ứng dụng.

### Frontend

- Rà soát `index.html` trên nhánh hiện tại cho thấy các lệnh Firestore trực tiếp chỉ đọc document `users/{uid}`; không có truy vấn trực tiếp các collection đặc quyền hoặc ghi Firestore từ trình duyệt.
- Các luồng dữ liệu lớp, học sinh, đề thi, kết quả và tài liệu đã có transport adapter gọi Functions.
- `USE_SERVER_DATA_FLOW`, `USE_SERVER_QUIZ_FLOW` và `USE_SERVER_ACCOUNT_PROVISIONING` vẫn tắt. Các luồng lưu trữ cục bộ/logic đề cũ vẫn tồn tại; không được coi dữ liệu local hoặc điểm do client tính là dữ liệu cloud đã xác minh.
- Đã bổ sung regression test để ngăn frontend thêm truy cập Firestore trực tiếp ngoài collection hồ sơ người dùng.

### Firebase Functions

- Endpoint bảo vệ yêu cầu Firebase ID token hợp lệ, kiểm tra thu hồi token, hồ sơ tồn tại/đang active và role cho phép.
- Các API dữ liệu áp dụng kiểm tra quyền sở hữu lớp, giáo viên, học sinh, đề thi và kết quả ở phía máy chủ.
- Câu hỏi công khai được tách khỏi answer key; học sinh không nhận answer key trước khi nộp.
- Chấm điểm và đồng hồ làm bài do máy chủ quyết định; dữ liệu điểm/thời gian từ client không được tin cậy.
- CORS allowlist giới hạn origin trình duyệt vào GitHub Pages của repo và localhost phục vụ phát triển. CORS không thay thế xác thực; request không có Origin vẫn phải qua kiểm tra token ở các API được bảo vệ.
- Frontend đã tích hợp Firebase App Check compat SDK, khởi tạo reCAPTCHA Enterprise khi có site key trong meta `firebase-app-check-site-key`, tự làm mới token và gửi `X-Firebase-AppCheck` cho cả API thông thường lẫn API cấp tài khoản. Meta hiện để trống vì site key phải được tạo/đăng ký bởi chủ dự án.

### CI

Workflow CI thành công trên head commit hiện tại:
- Commit: `554277b5ece51a38329a5b76755e0969b1227263`
- Run: https://github.com/huynhattran/homework/actions/runs/50768412807
- Tất cả bước đều pass: cài dependencies, production dependency audit, unit tests, Firestore Rules Emulator, Functions integration (bao gồm kiểm thử rate limit HTTP 429 bằng tài khoản riêng) và kiểm tra cú pháp inline JavaScript.

Kiểm thử bổ sung trên PR #4:
- Commit: `167da0d98e0dc121c8651f6dc3f85662f0af0fb8`
- Run #483: https://github.com/huynhattran/homework/actions/runs/50770799279 — thành công toàn bộ 10 bước, bao gồm regression tests xác nhận feature flags tiếp tục tắt, luồng thi và cấp tài khoản fail-closed khi backend chưa deploy, loader dữ liệu giáo viên/học sinh dùng server adapters, cùng các kiểm thử Emulator và kiểm tra cú pháp.

## Rủi ro và việc còn phải xử lý

1. **App Check chưa enforce:** frontend đã sẵn sàng gửi token nhưng meta site key còn trống và `ENFORCE_APP_CHECK` mặc định không bật. Chủ dự án cần tạo/đăng ký reCAPTCHA Enterprise Web key cho domain GitHub Pages, điền site key vào meta `firebase-app-check-site-key`, kiểm tra App Check metrics, rồi mới bật `ENFORCE_APP_CHECK=true` cho Functions sau smoke-test.
2. **Rate limit chưa phải chống lạm dụng toàn diện:** giới hạn hiện theo UID và tên endpoint tường minh trong cửa sổ phút (không phụ thuộc tên service emulator/Cloud Run); integration test kiểm tra ngưỡng 8 request/phút của endpoint bắt đầu bài thi. Đây không phải IP/global limit. Cần giám sát, xác định ngưỡng vận hành và đánh giá chi phí Firestore.
3. **TTL đã cấu hình trong repo, chưa triển khai lên Firebase:** `firestore.indexes.json` khai báo TTL cho collection group `_rate_limits`, field `expiresAt` và regression test kiểm tra cấu hình này. Chủ dự án vẫn cần deploy cấu hình Firestore indexes/TTL và xác nhận trạng thái policy trên Firebase/Google Cloud Console. TTL chỉ dọn dữ liệu hết hạn, không phải cơ chế rate limit.
4. **Backend chưa triển khai:** chưa có kiểm thử end-to-end trên endpoint production/staging.
5. **Dữ liệu legacy chưa migration:** công cụ chỉ dry-run mặc định; chưa đọc/ghi dữ liệu Firebase thật. Cần dry-run, sao lưu và phê duyệt của chủ dự án.
6. **Vị trí Firestore chưa xác minh:** cần đối chiếu region thực tế với `FUNCTIONS_REGION`.
7. **Rules hiện tại khóa các collection nghiệp vụ:** không được nới Rules cho client để sửa lỗi giao diện. Khi cần, phải thiết kế Rules tối thiểu theo từng luồng, có emulator test và review riêng.
8. **Luồng cũ/local:** phải hoàn tất tích hợp UI server-backed và kiểm thử để bảo đảm client không dùng dữ liệu local hoặc kết quả client-side làm nguồn dữ liệu chính thức.
9. **Giám sát vận hành:** cần cấu hình cảnh báo lỗi Functions, quota, chi phí và bất thường truy cập trước khi mở cho người dùng thật.

## Điều kiện đóng giai đoạn 1

- [x] Xác minh Rules hiện tại là deny-by-default ngoài hồ sơ cá nhân.
- [x] Rà soát quyền truy cập Firestore trực tiếp trong frontend.
- [x] Xác minh các API được bảo vệ bằng ID token, trạng thái tài khoản và role.
- [x] Xác minh các endpoint nhạy cảm có rate limit và App Check hook.
- [x] Thêm regression test giới hạn truy cập Firestore từ browser.
- [x] Bổ sung integration test rate limit theo endpoint trong Functions Emulator.
- [x] Thêm frontend App Check SDK adapter, token header và regression test.
- [x] CI chạy thành công trên head commit `554277b5ece51a38329a5b76755e0969b1227263`: dependency audit, unit tests (bao gồm kiểm thử TTL config), Firestore Rules Emulator, Functions integration (bao gồm rate limit HTTP 429) và inline JavaScript syntax đều pass.
- [x] Khai báo TTL policy `_rate_limits.expiresAt` trong `firestore.indexes.json` và thêm regression test.
- [ ] Deploy TTL policy lên Firebase và xác minh trạng thái active.
- [ ] Chủ dự án cấu hình site key và smoke-test App Check trên môi trường thử nghiệm.
- [ ] Chốt TTL/rate-limit/monitoring với chủ dự án.
- [ ] Hoàn thành kiểm thử bảo mật end-to-end trước khi bật feature flags.

**Không có dữ liệu Firebase thật nào được đọc, sửa, xóa hoặc di chuyển trong đợt rà soát này. Không triển khai Functions, không thay đổi Rules và không công khai website.**


## Quyết định phạm vi phát hành tối giản

Để phù hợp website quy mô nhỏ, không coi TTL, reCAPTCHA Enterprise/App Check enforcement, Storage/upload hoặc chống lạm dụng IP/toàn cục là điều kiện bắt buộc của đợt đầu. Có thể hoãn các phần này mà không làm giảm tính riêng tư nếu giữ nguyên các kiểm soát cốt lõi: Functions xác thực ID token, kiểm tra trạng thái/vai trò/quyền sở hữu; answer key chỉ nằm ở vùng server; Firestore Rules tiếp tục deny-by-default; rate limit UID/endpoint tiếp tục hoạt động.

**Các chặn an toàn vẫn còn:** Functions chưa deploy; feature flags vẫn tắt; migration dữ liệu quiz cũ chưa chạy; chưa smoke-test với tài khoản thử nhiều vai trò; chưa xác minh region Firestore; chủ dự án/người có trách nhiệm chưa xem xét điều kiện Cloud Billing. Vì vậy chưa được bật luồng mới hoặc public website với dữ liệu học sinh thật.

**Không cần làm trong đợt đầu:** deploy TTL, đăng ký reCAPTCHA Enterprise, bật App Check enforcement, triển khai Firebase Storage, xây hệ thống chống abuse IP/global. Không bật các thành phần này chỉ để hoàn thành checklist.
