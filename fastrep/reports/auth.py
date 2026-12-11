"""Authentication utilities: password hashing, session cookies, and signed Bearer tokens."""
import hashlib
import hmac
from functools import wraps
from typing import Optional

from django.contrib.auth.hashers import check_password, make_password
from django.core import signing
from django.http import JsonResponse

from .models import User

TOKEN_SALT = "fastrep.api.token.v1"
TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 7  # 7 days
PRIVILEGED_ROLES = {User.ROLE_ADMIN, User.ROLE_PETUGAS, User.ROLE_KAPRODI}


def hash_password(raw_password: str) -> str:
    """Hash a password using Django's PBKDF2-SHA256 hasher."""
    return make_password(raw_password)


def verify_password(raw_password: str, stored_hash: str) -> bool:
    """Verify against Django PBKDF2/Argon2 hashes or legacy SHA-256('fastrep|' + pw) from schema.sql."""
    if not stored_hash:
        return False
    if "$" in stored_hash:
        return check_password(raw_password, stored_hash)
    legacy_digest = hashlib.sha256(f"fastrep|{raw_password}".encode("utf-8")).hexdigest()
    return hmac.compare_digest(legacy_digest, stored_hash.lower())


def create_access_token(user: User) -> str:
    """Create an HMAC-signed token bound to user id and role."""
    payload = {
        "uid": user.id_user,
        "role": user.role,
        "sig": hashlib.sha256(user.password_hash.encode("utf-8")).hexdigest()[:12],
    }
    return signing.dumps(payload, salt=TOKEN_SALT)


def decode_access_token(token: str) -> Optional[User]:
    """Decode and validate an access token, returning the active User or None."""
    try:
        payload = signing.loads(token, salt=TOKEN_SALT, max_age=TOKEN_MAX_AGE_SECONDS)
    except signing.BadSignature:
        return None
    user = User.objects.filter(id_user=payload.get("uid"), is_active=True).first()
    if not user:
        return None
    expected_sig = hashlib.sha256(user.password_hash.encode("utf-8")).hexdigest()[:12]
    if not hmac.compare_digest(expected_sig, payload.get("sig", "")):
        return None
    return user


def get_request_user(request) -> Optional[User]:
    """Resolve authenticated Fast Rep user from Authorization header or Django session."""
    auth_header = request.headers.get("Authorization", "").strip()
    if auth_header:
        parts = auth_header.split(None, 1)
        if len(parts) == 2 and parts[0].lower() in ("bearer", "token"):
            user = decode_access_token(parts[1].strip())
            if user:
                return user

    user_id = request.session.get("fastrep_user_id")
    if user_id:
        return User.objects.filter(id_user=user_id, is_active=True).first()
    return None


def login_session(request, user: User) -> None:
    """Persist user ID in Django session."""
    request.session["fastrep_user_id"] = user.id_user
    request.session["fastrep_role"] = user.role


def logout_session(request) -> None:
    """Clear Fast Rep keys from Django session."""
    request.session.pop("fastrep_user_id", None)
    request.session.pop("fastrep_role", None)


def is_admin_role(user: Optional[User]) -> bool:
    return bool(user and user.role in PRIVILEGED_ROLES)


def api_login_required(view_func):
    """Decorator ensuring request has a valid authenticated Fast Rep user."""

    @wraps(view_func)
    def wrapper(request, *args, **kwargs):
        user = get_request_user(request)
        if not user:
            return JsonResponse(
                {"detail": "Autentikasi diperlukan. Silakan masuk terlebih dahulu."},
                status=401,
            )
        request.api_user = user
        return view_func(request, *args, **kwargs)

    return wrapper


def api_admin_required(view_func):
    """Decorator ensuring request comes from an admin/staff role."""

    @wraps(view_func)
    def wrapper(request, *args, **kwargs):
        user = get_request_user(request)
        if not user:
            return JsonResponse(
                {"detail": "Autentikasi diperlukan. Silakan masuk terlebih dahulu."},
                status=401,
            )
        if not is_admin_role(user):
            return JsonResponse(
                {"detail": "Akses ditolak. Hanya admin yang diizinkan."},
                status=403,
            )
        request.api_user = user
        return view_func(request, *args, **kwargs)

    return wrapper
