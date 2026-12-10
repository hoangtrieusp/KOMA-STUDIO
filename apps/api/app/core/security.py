import hashlib
import hmac
import ipaddress


def verify_constant_time(provided: str | None, expected: str) -> bool:
    if not provided or not expected:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))


def compute_s2s_signature(payload: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def verify_s2s_signature(payload: bytes, provided_sig: str | None, secret: str) -> bool:
    if not provided_sig or not secret:
        return False
    expected = compute_s2s_signature(payload, secret)
    return hmac.compare_digest(provided_sig, expected)


def compute_ip_hmac(raw_ip: str, ip_hmac_key: str) -> str:
    """Hash IP subnet (/24 for IPv4, /48 for IPv6) with HMAC-SHA256 (never hash raw IP)."""
    addr = ipaddress.ip_address(raw_ip.strip())
    if isinstance(addr, ipaddress.IPv4Address):
        network = ipaddress.ip_network(f"{addr}/24", strict=False)
    else:
        network = ipaddress.ip_network(f"{addr}/48", strict=False)
    return hmac.new(
        ip_hmac_key.encode("utf-8"),
        str(network).encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
