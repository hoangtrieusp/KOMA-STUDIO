-- Static seed Pre-Data (4 physical warehouses + virtual IN-TRANSIT & QUARANTINE + watermark)
INSERT INTO public.warehouses (code, name, is_hub, is_virtual, pos_terminal_code)
VALUES
  ('HUB-HCM', 'Kho Tong Thu Duc (Hub)', TRUE, FALSE, NULL),
  ('HCM-Q1', 'Chi nhanh Quan 1', FALSE, FALSE, 'POS-HCM-Q1-01'),
  ('HCM-TD', 'Chi nhanh Thu Duc', FALSE, FALSE, 'POS-HCM-TD-01'),
  ('HN-CG', 'Chi nhanh Cau Giay', FALSE, FALSE, 'POS-HN-CG-01'),
  ('IN-TRANSIT', 'Kho Ao Dang Luan Chuyen', FALSE, TRUE, NULL),
  ('HCM-Q1-QUARANTINE', 'Kho Cach Ly Loi Quan 1', FALSE, TRUE, NULL),
  ('HCM-TD-QUARANTINE', 'Kho Cach Ly Loi Thu Duc', FALSE, TRUE, NULL),
  ('HN-CG-QUARANTINE', 'Kho Cach Ly Loi Cau Giay', FALSE, TRUE, NULL)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.bi_refresh_state (view_name, refreshed_until_date)
VALUES
  ('mv_daily_channel_revenue', DATE '2026-06-11'),
  ('mv_sku_velocity_7d', DATE '2026-06-11'),
  ('mv_branch_margin_daily', DATE '2026-06-11'),
  ('mv_marketplace_payout_daily', DATE '2026-06-11'),
  ('mv_inventory_health_daily', DATE '2026-06-11'),
  ('mv_customer_cohort_monthly', DATE '2026-06-11')
ON CONFLICT (view_name) DO NOTHING;
