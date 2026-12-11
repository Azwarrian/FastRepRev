"""Custom CSRF middleware: keeps CSRF protection for browser cookies while allowing Bearer token & auth API clients."""
from django.middleware.csrf import CsrfViewMiddleware

CSRF_EXEMPT_API_PATHS = {
    "/api/auth/login/",
    "/api/auth/register/",
    "/api/auth/logout/",
}


class FastRepCsrfMiddleware(CsrfViewMiddleware):
    def process_view(self, request, callback, callback_args, callback_kwargs):
        if request.path.startswith("/api/"):
            auth_header = request.headers.get("Authorization", "").strip()
            if auth_header or request.path in CSRF_EXEMPT_API_PATHS:
                return None
        return super().process_view(request, callback, callback_args, callback_kwargs)
