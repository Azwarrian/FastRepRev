"""REST API URL routing for Fast Rep."""
from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.health_view, name="api-health"),
    # Auth
    path("auth/register/", views.auth_register_view, name="api-register"),
    path("auth/login/", views.auth_login_view, name="api-login"),
    path("auth/logout/", views.auth_logout_view, name="api-logout"),
    path("auth/me/", views.auth_me_view, name="api-me"),
    # Reference data
    path("categories/", views.categories_list_view, name="api-categories"),
    path("damage-categories/", views.damage_categories_list_view, name="api-damage-categories"),
    path("facilities/", views.facilities_view, name="api-facilities"),
    # Dashboard & Reports
    path("dashboard/stats/", views.dashboard_stats_view, name="api-dashboard-stats"),
    path("reports/", views.reports_list_create_view, name="api-reports"),
    path("reports/<int:report_id>/", views.report_detail_view, name="api-report-detail"),
    path("reports/<int:report_id>/status/", views.report_status_update_view, name="api-report-status"),
    # Verifications, Repair Tasks, AI Analyses & Notifications
    path("reports/<int:report_id>/verifications/", views.report_verifications_view, name="api-report-verifications"),
    path("reports/<int:report_id>/tasks/", views.report_tasks_view, name="api-report-tasks"),
    path("tasks/<int:task_id>/", views.repair_task_detail_view, name="api-task-detail"),
    path("reports/<int:report_id>/ai-analyses/", views.report_ai_analyses_view, name="api-report-ai"),
    path("notifications/", views.notifications_list_view, name="api-notifications"),
    path("notifications/<int:notif_id>/read/", views.notification_read_view, name="api-notification-read"),
]
