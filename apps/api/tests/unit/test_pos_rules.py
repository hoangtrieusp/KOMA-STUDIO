from datetime import date
from uuid import uuid4

import pytest
from app.core.deps import CurrentUser
from app.modules.catalog.service import is_valid_ean13
from app.modules.orders import service as orders_service
from app.modules.pos import service
from fastapi import HTTPException
from koma_contracts import OrderStatus, UserRole


def _user(role: UserRole, branch=None) -> CurrentUser:
    return CurrentUser(user_id=uuid4(), email="s@koma.vn", role=role, branch_id=branch)


def test_ean13_check_digit():
    assert is_valid_ean13("8930000000019")
    assert not is_valid_ean13("8930000000018")
    assert not is_valid_ean13("893000000001")


def test_staff_cannot_use_another_branch():
    own, other = uuid4(), uuid4()
    for role in (UserRole.POS_STAFF, UserRole.STORE_MANAGER):
        assert service.resolve_branch(_user(role, own), None) == own
        with pytest.raises(HTTPException) as err:
            service.resolve_branch(_user(role, own), other)
        assert err.value.status_code == 403
        detail = err.value.detail
        assert isinstance(detail, dict), f"expected dict detail, got {type(detail).__name__}"
        assert detail["code"] == "FORBIDDEN_BRANCH_SCOPE"

def test_super_admin_must_name_a_branch():
    branch = uuid4()
    admin = _user(UserRole.SUPER_ADMIN)
    assert service.resolve_branch(admin, branch) == branch
    with pytest.raises(HTTPException):
        service.resolve_branch(admin, None)


def test_order_code_is_stable_per_cashier_and_key():
    cashier = uuid4()
    code = service.pos_order_code(cashier, "key-00001")
    assert code == service.pos_order_code(cashier, "key-00001")
    assert code != service.pos_order_code(cashier, "key-00002")
    assert code != service.pos_order_code(uuid4(), "key-00001")


def test_merge_items():
    v = uuid4()
    assert service.merge_items([(v, 1), (v, 2)]) == {v: 3}


def test_line_credit_never_exceeds_paid():
    parts = [service.line_credit(100_000, 3, i, 1) for i in range(3)]
    assert parts == [33_333, 33_333, 33_334]
    assert sum(parts) == 100_000
    with pytest.raises(ValueError):
        service.line_credit(100_000, 3, 3, 1)


@pytest.mark.parametrize(
    ("credit", "new", "expected"),
    [(200, 200, (0, 0)), (200, 150, (50, 0)), (200, 260, (0, 60)), (200, 0, (200, 0))],
)
def test_settle(credit, new, expected):
    assert service.settle(credit, new) == expected


def test_vn_day_starts_at_17h_utc():
    start, end = service.vn_day_range(date(2026, 12, 23))
    assert start.timestamp() % 86_400 == 17 * 3600
    assert (end - start).days == 1


def test_shift_summary_totals():
    out = service.build_summary(
        business_date=date(2026, 12, 23),
        warehouse_id=uuid4(),
        own_only=True,
        sales=[{"provider": "CASH", "orders": 2, "gross": 300, "discount": 50, "total": 250}],
        returns=[
            {"type": "RETURN", "provider": None, "n": 1, "refund": 80, "surcharge": 0},
            {"type": "EXCHANGE", "provider": "POS_QR", "n": 1, "refund": 0, "surcharge": 20},
        ],
    )
    assert (out.order_count, out.return_count, out.exchange_count) == (2, 1, 1)
    assert [(p.method, p.amount_vnd) for p in out.payments] == [("CASH", 250), ("POS_QR", 20)]
    assert out.net_collected_vnd == 190


def test_even_swap_ignores_voucher_difference():
    assert service.replacement_value(100_000, 100_000, 1, 90_000) == 90_000
    assert service.replacement_value(150_000, 100_000, 1, 90_000) == 150_000


def test_web_order_status_is_allowed_by_database():
    assert orders_service.ORDER_PENDING == OrderStatus.PENDING_PAYMENT
