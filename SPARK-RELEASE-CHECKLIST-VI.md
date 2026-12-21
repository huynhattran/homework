# Checklist phát hành Spark-only

Ngày rà soát: 21/12/2026

Tài liệu này là cổng kiểm tra trước khi phát hành, không phải xác nhận website đã sẵn sàng.

## Giới hạn cố định

- Hosting tĩnh GitHub Pages.
- Firebase Authentication và Cloud Firestore trên gói Spark.
- Không bật Blaze, Cloud Billing, Cloud Functions, Storage upload hoặc dịch vụ trả phí.
- Không đưa mật khẩu, private key, service-account JSON hoặc token quản trị vào repository hay frontend.
- Không dùng điểm do trình duyệt tính làm điểm thi chính thức.
- Không cam kết giữ bí mật answer key trong mô hình client-only.

## Các việc đã có trong nhánh thử nghiệm

- Candidate Rules tách riêng tại `firestore.spark.rules`; chưa thay `firestore.rules`.
- Emulator tests cho hồ sơ, lớp, đề, câu hỏi, answer key luyện tập, bài nộp, tài liệu và truy cập chéo lớp.
- Đã nối UI Spark cho đăng nhập, tải lớp/học sinh/đề/bài nộp/tài liệu; học sinh mở đề đúng lớp, làm bài luyện tập, lưu kết quả và xem lại chi tiết. Lưu ý: các luồng này mới được kiểm tra bằng unit/contract tests và Rules Emulator; chưa được chạy E2E bằng tài khoản Firebase thật.
- Đã nối luồng giáo viên tạo đề Spark mới theo ba giai đoạn: metadata chưa xuất bản, câu hỏi không chứa đáp án + answer key luyện tập, rồi mới xuất bản.
- Đã thêm tải dữ liệu bài nộp theo lớp cho giáo viên; điểm hiển thị rõ là dữ liệu luyện tập do client chấm, không phải kết quả thi chính thức.
- Đã thêm tải nội dung đề khi xuất PDF; đề Spark đã xuất bản không cho sửa/xóa từ giao diện.
- Tài liệu lớp hiện chỉ đọc metadata; giao diện ẩn thao tác tạo/xóa và không sử dụng Firebase Storage.
- Cấp tài khoản học sinh vẫn là thao tác thủ công của chủ dự án trong Firebase Console; giao diện không tự cấp role/hồ sơ.
- Holding mode vẫn bật; Playwright hiện đã kiểm tra trang holding trên desktop/mobile, cấu hình Firebase và xác nhận không đọc Firestore/Storage. Đây chưa phải E2E đăng nhập hoặc thao tác dữ liệu.

## Cổng bắt buộc trước khi mở website

1. CI đầy đủ đã thành công trên commit mới nhất được kiểm tra `0f7a89c82fa398a5f3e1f475667e76f3da347bb6`: [run 50797888959](https://github.com/huynhattran/homework/actions/runs/50797888959). Job `unit-tests` và tất cả bước trong job đều thành công: cài dependencies, audit dependency production, unit tests, Firestore Rules Emulator, Spark candidate Rules Emulator, Firebase Functions integration, kiểm tra cú pháp JavaScript và Playwright holding-screen smoke.
2. Rà soát diff cuối cùng của `index.html`, `firestore.spark.rules`, `firestore.indexes.json` và các test. Candidate Rules hiện khóa ghi câu hỏi/answer key sau khi đề được xuất bản.
3. Hoàn thiện chuyển đổi giao diện: đăng nhập, lớp, danh sách học sinh, danh sách đề, làm bài luyện tập, nộp bài, lịch sử điểm luyện tập và tài liệu chỉ đọc.
4. Thêm kiểm thử giao diện thực tế trên project thử nghiệm và tài khoản giả lập; không thử bằng hồ sơ học sinh thật.
5. Xác minh truy vấn thực tế không cần quyền đọc collection rộng và mọi thao tác ghi bị Rules giới hạn đúng.
6. Kiểm tra hiển thị lỗi khi tài khoản không có hồ sơ active, sai lớp, đề legacy hoặc thiếu chỉ mục.
7. Chỉ sau khi các bước trên đạt mới xem xét thay Firestore Rules production bằng candidate Rules.
8. Chỉ sau khi Rules đã được kiểm tra trên project thử nghiệm mới xem xét hợp nhất nhánh phát hành GitHub Pages.
9. Sau phát hành, kiểm tra trang công khai, đăng nhập, phân quyền hai lớp thử nghiệm và đăng xuất trên trình duyệt.

## Cấu hình triển khai đã chuẩn bị và phần cần chủ dự án xác nhận

- Workflow GitHub Pages đã có tại `.github/workflows/deploy-pages.yml`; workflow build đúng một tệp `index.html`, tạo `.nojekyll`, rồi deploy artifact bằng GitHub Pages Actions.
- Workflow chỉ tự chạy khi có push vào nhánh `main`; cũng có `workflow_dispatch` để chạy thủ công. PR chưa được hợp nhất nên workflow chưa phát hành website.
- Firebase web config trong `index.html` đang trỏ đúng project ID `eduquiz-bef6d`. Web API key là cấu hình client công khai, không phải service-account/private key; không dùng nó làm cơ chế bảo mật.
- App Check site key hiện để trống và App Check chưa được kích hoạt. Không bật một provider có thể phát sinh chi phí khi chưa xác nhận giới hạn miễn phí và cấu hình provider.
- Chủ dự án xác nhận đã hoàn thành các mục Firebase Console: bật Authentication provider Email/Password, thêm `huynhattran.github.io` vào Authorized domains và tạo tài khoản thử nghiệm giáo viên/học sinh. Đây là xác nhận của chủ dự án, chưa được trợ lý xác minh độc lập qua Firebase Console/API. Không yêu cầu hoặc lưu mật khẩu.
- Cấu hình Pages source phải là GitHub Actions trong Settings → Pages. Quyền này thuộc cài đặt repository; không thể xác nhận hoặc thay đổi chỉ bằng commit mã nguồn.
- Chỉ mục Firestore trong `firestore.indexes.json` đã có trong repository nhưng chưa được triển khai lên Firebase project. Không deploy indexes hoặc candidate Rules production trước khi có project thử nghiệm và kiểm thử luồng đăng nhập/dữ liệu đầy đủ.

## Tài khoản

Vì không có backend tin cậy trên Spark để tạo tài khoản và gán role, chủ dự án phải tạo trước Firebase Authentication users và hồ sơ `users/{uid}` tương ứng bằng Firebase Console. Không bật đăng ký công khai và không cho trình duyệt ghi role hoặc hồ sơ.

Không gửi mật khẩu, mã xác thực, service-account key hoặc thông tin đăng nhập cho trợ lý. Dùng dữ liệu giả lập trong bước thử nghiệm.

## Quy tắc dữ liệu luyện tập

- Chỉ hỗ trợ quiz `schemaVersion: 2`.
- Document đề và câu hỏi không chứa `answer`, `correctAnswer` hoặc `explanation`.
- Answer key được học sinh đúng lớp đọc trong trình duyệt; người dùng có kỹ năng kỹ thuật có thể xem được.
- Điểm và câu trả lời do client gửi có thể bị sửa trước khi ghi; chỉ dùng tham khảo/luyện tập.
- Bài nộp là immutable; không có thao tác sửa/xóa từ client.
- Tài liệu lớp chỉ đọc metadata; không upload hoặc tải tệp qua Firebase Storage trong bản Spark-only hiện tại.

## Trạng thái phát hành hiện tại

**Chưa phát hành.** CI trên commit `0f7a89c82fa398a5f3e1f475667e76f3da347bb6` đã đạt (run `50797888959`), nhưng kiểm thử trình duyệt mới chỉ xác nhận holding screen; repository hiện chưa có harness E2E đăng nhập giáo viên/học sinh chạy cùng Auth + Firestore Emulator. Candidate Rules đã được kiểm thử bằng Firestore Emulator, nhưng chưa được xác minh trên project Firebase thử nghiệm độc lập. Giữ `SPARK_ONLY_PUBLIC_MODE = true`, giữ production `firestore.rules` deny-by-default, không hợp nhất PR và không deploy cho đến khi E2E và kiểm tra Rules/queries trên project thử nghiệm hoàn tất. Cấu hình Firebase Console và tài khoản thử nghiệm đã được chủ dự án xác nhận hoàn thành, nhưng chưa có xác minh độc lập.
