# Phương án EduQuiz miễn phí hoàn toàn — không Cloud Billing

## Quyết định phạm vi

Mục tiêu là giữ chi phí nền tảng ở mức 0 đồng: không liên kết Cloud Billing, không nâng Firebase lên Blaze, không triển khai Cloud Functions/Cloud Run, không dùng dịch vụ trả phí hoặc dịch vụ có thể phát sinh phí.

Phương án lưu trữ và phát hành dự kiến:
- GitHub Pages để phục vụ website tĩnh.
- Firebase Authentication trên gói Spark chỉ khi cần đăng nhập.
- Firestore trên Spark chỉ trong hạn mức miễn phí và chỉ cho dữ liệu được thiết kế quyền truy cập an toàn.
- Không dùng Firebase Storage, Cloud Functions, Cloud Run, reCAPTCHA Enterprise hoặc dịch vụ cần billing.

## Giới hạn bảo mật không thể né tránh

Firestore Rules hiện tại cố ý từ chối toàn bộ truy cập dữ liệu nghiệp vụ từ trình duyệt. Chỉ cho người dùng đăng nhập đọc hồ sơ của chính họ. Giữ nguyên chính sách này cho tới khi có thiết kế Rules an toàn được kiểm thử.

Không có backend tin cậy thì trình duyệt không thể giữ bí mật answer key hoặc tự chấm điểm có giá trị chính thức. Bất kỳ đáp án nào được gửi xuống JavaScript/trình duyệt đều có thể bị người dùng xem; mọi điểm số do trình duyệt tính đều có thể bị sửa.

Vì vậy, trong phiên bản không Cloud Billing:
- Không cung cấp kỳ thi chính thức có đáp án bí mật hoặc điểm số cần xác minh.
- Không lưu hồ sơ học sinh, danh sách lớp, bài nộp hoặc kết quả riêng tư vào collection công khai hay mở Rules rộng để giao diện chạy.
- Chỉ cung cấp nội dung học tập/luyện tập được xác định là công khai; nếu có đáp án thì phải coi đáp án đó là công khai.
- Có thể lưu tiến độ luyện tập cục bộ trên thiết bị, nhưng phải ghi rõ dữ liệu này không đồng bộ, không phải hồ sơ chính thức và có thể mất khi xóa dữ liệu trình duyệt.
- Nếu cần quản lý học sinh, phân quyền giáo viên, lưu bài nộp riêng tư và chấm điểm đáng tin cậy, phải có backend tin cậy. Không được giả vờ rằng Spark-only client code có thể thay thế backend.

## Trạng thái hiện tại cần lưu ý

- Các feature flags `USE_SERVER_ACCOUNT_PROVISIONING`, `USE_SERVER_QUIZ_FLOW` và `USE_SERVER_DATA_FLOW` đang tắt.
- Firestore Rules trên nhánh kiểm thử là deny-by-default ngoài thao tác đọc hồ sơ cá nhân.
- Frontend vẫn còn các luồng cũ dùng localStorage/IndexedDB và logic bài thi phía trình duyệt. Chúng chưa được chứng nhận an toàn cho dữ liệu học sinh hoặc kỳ thi chính thức.
- Backend Firebase Functions có trong repository nhưng chưa triển khai. Không triển khai backend này theo mục tiêu Spark-only.
- PR/nhánh hiện có chưa được merge hoặc đưa lên production.

## Dọn cấu hình triển khai cũ

- Đã loại bỏ Netlify CLI và script `netlify dev` khỏi `package.json` ở thư mục gốc; repository dùng GitHub Pages làm nơi phát hành tĩnh.
- Backend Firebase Functions vẫn được giữ trong thư mục `functions/` để bảo toàn mã nguồn và kiểm thử, nhưng không được triển khai trong phương án Spark-only. Việc có mã nguồn trong GitHub không đồng nghĩa Functions đang chạy hoặc phát sinh phí.
- Workflow kiểm thử được cấu hình chạy khi tài liệu Spark-only hoặc cấu hình package gốc thay đổi.
- Script kiểm tra frontend trong CI cũng xác nhận ba server feature flags vẫn `false`, JavaScript inline không lỗi cú pháp và Firestore Rules vẫn giữ đúng ba quyền: đọc hồ sơ cá nhân, từ chối ghi/liệt kê hồ sơ, và từ chối toàn bộ dữ liệu còn lại.

## Các bước thực hiện trên nhánh riêng

1. Giữ nguyên các feature flags server ở trạng thái tắt và giữ Firestore Rules đóng.
2. Rà soát giao diện để xác định những màn hình nào có thể chạy như website luyện tập công khai mà không dùng dữ liệu riêng tư.
3. Ẩn hoặc khóa các luồng quản lý lớp, cấp tài khoản, đề thi chính thức, bài nộp và bảng điểm cho tới khi có backend phù hợp.
4. Nếu giữ tính năng luyện tập, chỉ dùng bộ câu hỏi/đáp án mà chủ nội dung chấp thuận công khai; hiển thị rõ đây là tự luyện, không phải bài thi chính thức.
5. Kiểm thử website tĩnh trên GitHub Pages và rà soát để không có thông tin bí mật, khóa dịch vụ hoặc dữ liệu học sinh trong repository.
6. Chỉ sau khi kiểm thử và review mới cân nhắc merge/deploy.

## Điều kiện không được vi phạm

- Không bật Cloud Billing/Blaze.
- Không đưa service-account key, mật khẩu, token hoặc dữ liệu cá nhân học sinh vào repository.
- Không nới Firestore Rules thành quyền đọc/ghi rộng để sửa lỗi giao diện.
- Không đưa answer key riêng tư vào frontend.
- Không coi localStorage, điểm client-side hoặc trạng thái UI là dữ liệu có thẩm quyền.
- Không merge hoặc phát hành bản chưa được kiểm thử.

## Kết luận

Spark-only phù hợp với website tĩnh và nội dung luyện tập công khai. Nó không đủ để cung cấp an toàn các luồng quản lý học sinh và thi/chấm điểm chính thức hiện có. Nếu không chấp nhận giới hạn này thì yêu cầu “miễn phí hoàn toàn” và yêu cầu giữ bí mật đáp án/dữ liệu học sinh đang xung đột; cần chọn backend khác có chi phí/điều khoản rõ ràng hoặc thu hẹp chức năng.

## Rà soát phát hành GitHub Pages

- Workflow `.github/workflows/deploy-pages.yml` chỉ chạy khi có push lên nhánh `main` hoặc được chạy thủ công; thay đổi trên nhánh PR không tự xuất bản website.
- Workflow chỉ sao chép `index.html` vào artifact tĩnh `_site`; không triển khai Firebase Functions và không thay đổi Firestore Rules.
- `firebase.json` còn khai báo thư mục Functions để phục vụ cấu hình/emulator và kiểm thử. Đây không phải bằng chứng Functions đã được triển khai.
- Firestore Rules trên nhánh này vẫn chỉ cho phép người dùng đăng nhập đọc đúng hồ sơ `users/{uid}`; mọi collection nghiệp vụ khác bị từ chối.
- Chưa xác minh được cấu hình Pages trong phần Settings của repository, tên miền thực tế hoặc trạng thái triển khai production. Không được tuyên bố website đã public chỉ dựa vào việc có workflow.
- Trước khi phát hành, cần một lượt kiểm thử trình duyệt thực tế trên artifact Pages và kiểm tra nội dung tĩnh để xác nhận không có dữ liệu học sinh, answer key riêng tư hoặc thông tin bí mật.
- PR #5 hiện chỉ là nhánh kế hoạch và kiểm tra bảo vệ; CI #494 đã thành công. PR chưa được merge và workflow Pages chưa được kích hoạt từ nhánh này.



## Trạng thái chế độ phát hành an toàn

- `index.html` hiện bật `SPARK_ONLY_PUBLIC_MODE = true`: khi mở trang, ứng dụng đăng xuất phiên Firebase còn sót lại, không khôi phục phiên cũ và hiển thị trang giới thiệu tĩnh.
- Các màn hình đăng nhập, quản lý lớp, tài khoản học sinh, bài thi và bảng điểm bị khóa trong chế độ này. Điều hướng đến các màn hình nội bộ sẽ quay lại trang giới thiệu.
- Chưa có bộ câu hỏi công khai được chủ dự án xác nhận để đưa lên website; vì vậy không tự ý xuất bản dữ liệu hoặc đáp án đang có.
- Script kiểm tra frontend có thêm các điều kiện bắt buộc cho chế độ giới thiệu an toàn. Đây là kiểm tra mã nguồn tự động, không thay thế kiểm thử trình duyệt thật.
- Cấu hình GitHub Pages trong Settings chưa thể đọc bằng quyền công cụ GitHub hiện có. Chủ dự án cần xác nhận Source là **GitHub Actions** trước khi phát hành; không bật billing.
