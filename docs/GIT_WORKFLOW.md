# KOMA STUDIO — Quy Tắc Git & Quy Trình Làm Việc Nhóm

Tài liệu này quy định chuẩn nhánh, chuẩn commit, hooks tự động và cách xử lý sự cố Git cho cả 3 thành viên (`SV1`, `SV2`, `SV3`).

## 1. Kích hoạt quy tắc tự động (Chạy 1 lần duy nhất)
Mỗi thành viên sau khi `git clone` (hoặc `git pull origin main`) chạy:
```bash
npm run git:install-hooks
```
*(Nếu đã chạy `npm run setup:local` thì lệnh này đã được kích hoạt tự động).*
Hook sẽ tự cấu hình:
- `core.hooksPath = .githooks` (tự kiểm tra commit message, chặn file bí mật/`.env`, chặn file `> 2 MB`, chặn dấu conflict còn sót, chặn commit/push trực tiếp lên `main`).
- `commit.template = .gitmessage` (hiện gợi ý cú pháp khi gõ `git commit`).
- `fetch.prune = true` (tự dọn nhánh remote đã xóa).

## 2. Quy tắc đặt tên & tạo nhánh (Branching)
- **`main`**: Nhánh chuẩn luôn xanh (`CI pass`). **Cấm commit hoặc push trực tiếp** — mọi thay đổi đi qua Pull Request (PR).
- **3 nhánh vai trò cố định**: `sv1`, `sv2`, `sv3` (đã tạo sẵn trên GitHub).
- **Nhánh tính năng con (khuyên dùng cho từng task riêng)**: `<role>/<type>-<mo-ta-ngan>`
  - Tạo nhanh chuẩn từ `origin/main` mới nhất bằng 1 lệnh:
    ```bash
    npm run git:branch -- sv2 feat auth-login
    npm run git:branch -- sv3 fix cart-utm-tracking
    npm run git:branch -- sv1 chore absa-batch-job
    ```
  - Tham số hợp lệ: `<role>` là `sv1 | sv2 | sv3`; `<type>` theo chuẩn Conventional Commits bên dưới.

## 3. Quy tắc Commit (Conventional Commits — tự động chặn nếu sai)
Cú pháp bắt buộc:
```text
<type>(<scope>): <mô tả ngắn gọn <= 72 ký tự, rõ hành động>
```

| Type | Khi nào dùng | Ví dụ chuẩn |
| :--- | :--- | :--- |
| `feat` | Tính năng mới | `feat(auth): add login and refresh token rotation` |
| `fix` | Sửa lỗi | `fix(pos): prevent negative stock on offline retry` |
| `docs` | Tài liệu (`README`, `SPEC`, `DEPLOYMENT`) | `docs(git): add team workflow and hook rules` |
| `refactor` | Tái cấu trúc code, không đổi hành vi | `refactor(orders): extract checkout pricing helper` |
| `test` | Thêm/sửa test | `test(payments): add payos webhook signature cases` |
| `perf` | Tối ưu tốc độ / RAM | `perf(web): defer below-the-fold product gallery` |
| `style` | Format, lint, CSS nhỏ không đổi logic | `style(web): align mobile navbar spacing` |
| `build` / `ci` | Dependencies, Docker, GitHub Actions | `ci(guard): enforce conventional commit check` |
| `chore` | Việc vặt, cấu hình repo | `chore(contracts): regenerate openapi ts types` |
| `revert` | Hoàn tác commit trước đó | `revert: feat(auth): add login endpoint` |

**Scope gợi ý**: `sv1`, `sv2`, `sv3`, `auth`, `catalog`, `inventory`, `orders`, `payments`, `pos`, `reviews`, `ai`, `bi`, `web`, `seo`, `tracking`, `db`, `contracts`, `ci`, `docs`, `repo`.

## 4. Quy trình làm việc hằng ngày (5 bước chuẩn)
1. **Cập nhật code mới từ `main`** trước khi bắt đầu ngày mới:
   ```bash
   git fetch origin
   git merge origin/main
   ```
2. **Code trong phạm vi file của mình** (xem bảng quyền sở hữu trong `docs/TEAM_HANDOFF.md` & `.github/CODEOWNERS`). Nếu sửa schema/route API FastAPI, nhớ chạy:
   ```bash
   npm run contracts:gen
   ```
3. **Chạy Pre-PR Gate bắt buộc** trước khi push:
   ```bash
   npm run guard:all
   ```
4. **Commit nhỏ, rõ ràng & push lên nhánh của bạn**:
   ```bash
   git add <files>
   git commit -m "feat(auth): add register endpoint with pdpl consent"
   git push -u origin <ten-nhanh-cua-ban>
   ```
5. **Tạo Pull Request vào `main` trên GitHub**:
   - Điền checklist trong `PULL_REQUEST_TEMPLATE.md`.
   - Đợi GitHub Actions CI xanh + 1 thành viên review -> chọn **Squash and merge** -> xóa nhánh tính năng con (giữ lại `sv1`, `sv2`, `sv3` nếu làm việc dài hạn).

## 5. Bảo vệ tự động & Cấm kỵ tuyệt đối
- **KHÔNG** commit `.env`, `.env.local`, `.pem`, `.key`, hoặc file trọng số model AI (`local_artifacts/models/`).
- **KHÔNG** dùng `git add .` mù quáng — luôn kiểm tra `git status` trước khi commit.
- **KHÔNG** dùng `git push --force` lên `main` hoặc nhánh người khác đang làm.
- **KHÔNG** bỏ qua hook bằng `--no-verify` (trừ trường hợp SV1 xử lý khẩn cấp có sự đồng ý của nhóm).

## 6. Mẹo xử lý nhanh sự cố Git hay gặp
- **Lỡ commit nhầm file hoặc sai nội dung (chưa push)**:
  ```bash
  git reset --soft HEAD~1
  ```
  *(Giữ nguyên toàn bộ code vừa sửa để chỉnh lại và commit mới).*
- **Đang code dở cần nhảy sang nhánh khác**:
  ```bash
  git stash push -m "wip: dang lam gio hang"
  # ... chuyen nhanh xong quay lai ...
  git stash pop
  ```
- **Gặp conflict khi `git merge origin/main`**:
  - Mở file bị báo conflict, chọn bản đúng, xóa sạch các dòng `<<<<<<<`, `=======`, `>>>>>>>`.
  - Chạy `git add <file>` -> `git commit` -> `npm run guard:all`.
- **Chỉ dành cho SV1 khi cần push hotfix/release trực tiếp lên `main`**:
  ```bash
  # PowerShell:
  $env:ALLOW_MAIN_COMMIT="1"; git commit -m "chore(repo): ..."; git push origin main
  ```
