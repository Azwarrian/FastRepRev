"""Root URL configuration for Fast Rep."""
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve

from reports.views import index_view

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("reports.urls")),
    path("", index_view, name="home"),
    # Ensure logo.jpg works at root relative path (src="logo.jpg") as written in index.html
    re_path(r"^(?P<path>logo\.jpg)$", serve, {"document_root": settings.BASE_DIR / "static"}),
]

# Serve uploaded report media and static files in local deployment
urlpatterns += [
    re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}),
    re_path(r"^static/(?P<path>.*)$", serve, {"document_root": settings.BASE_DIR / "static"}),
]
