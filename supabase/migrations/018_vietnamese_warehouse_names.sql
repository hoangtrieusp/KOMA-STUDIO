-- Migration 018: Normalize Vietnamese diacritics on seeded warehouse/store display names.
-- Idempotent update keyed by warehouse code.

UPDATE public.warehouses
SET name = CASE code
    WHEN 'HUB-HCM' THEN 'Kho tổng Thủ Đức (Hub)'
    WHEN 'HCM-Q1' THEN 'Chi nhánh Quận 1'
    WHEN 'HCM-TD' THEN 'Chi nhánh Thủ Đức'
    WHEN 'HN-CG' THEN 'Chi nhánh Cầu Giấy'
    WHEN 'HCM-Q1-QUARANTINE' THEN 'Kho cách ly lỗi Quận 1'
    WHEN 'HCM-TD-QUARANTINE' THEN 'Kho cách ly lỗi Thủ Đức'
    ELSE name
END
WHERE code IN (
    'HUB-HCM',
    'HCM-Q1',
    'HCM-TD',
    'HN-CG',
    'HCM-Q1-QUARANTINE',
    'HCM-TD-QUARANTINE'
);
