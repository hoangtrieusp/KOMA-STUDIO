## Mô tả thay đổi (Summary)
- **Vai trò**: [ ] SV1 (AI/Data/Dashboard) | [ ] SV2 (Backend/Services/Security) | [ ] SV3 (Frontend/Digital Marketing)
- **Phạm vi PR**: (Ví dụ: PR-1 Auth + Catalog / PR-2 PDP + SEO)
- **Tóm tắt**:

## Checklist bắt buộc trước khi Merge (DoD)
- [ ] Đã chạy `npm run guard:all` ở máy cục bộ và **PASS 100%**
- [ ] (Nếu SV2 có thêm/sửa FastAPI route hoặc schema) Đã chạy `npm run contracts:gen` và commit cả `openapi.json` + `api-types.ts`
- [ ] Không commit file `.env`, key bí mật, hoặc file nhị phân `> 2 MB`
- [ ] Không sửa trái phạm vi sở hữu (`docs/TEAM_HANDOFF.md`); mọi thay đổi `migrations/` hoặc `app/core/` đã có SV1 review
- [ ] (SV2) Mọi thao tác tồn kho gọi atomic DB RPC, tiền VND dùng `int`, lỗi dùng `raise_api_error`, route public nhạy cảm có `create_rate_limiter`
- [ ] (SV3) Gọi API qua BFF `/api/backend/*`, không tick sẵn checkbox PDPL/Email, route động bọc `<Suspense>`
