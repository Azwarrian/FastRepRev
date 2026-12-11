from django.contrib import admin

from .models import (
    AIAnalysis,
    AIDetection,
    DamageCategory,
    Facility,
    Notification,
    RepairTask,
    Report,
    ReportCategory,
    ReportImage,
    ReportStatusHistory,
    ReportVerification,
    User,
)


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ("id_user", "nama_pengguna", "nama_lengkap", "role", "is_active", "created_at")
    list_filter = ("role", "is_active")
    search_fields = ("nama_pengguna", "nama_lengkap")


@admin.register(Facility)
class FacilityAdmin(admin.ModelAdmin):
    list_display = ("id_fasilitas", "kode_fasilitas", "nama_fasilitas", "gedung", "lantai", "is_active")
    list_filter = ("is_active", "gedung")
    search_fields = ("kode_fasilitas", "nama_fasilitas")


@admin.register(ReportCategory)
class ReportCategoryAdmin(admin.ModelAdmin):
    list_display = ("id_kategori", "nama_kategori", "ikon", "urutan")
    ordering = ("urutan",)


@admin.register(DamageCategory)
class DamageCategoryAdmin(admin.ModelAdmin):
    list_display = ("id_jenis_kerusakan", "nama_jenis", "deskripsi")


@admin.register(Report)
class ReportAdmin(admin.ModelAdmin):
    list_display = (
        "kode_laporan",
        "nama_barang",
        "lokasi_barang",
        "kategori",
        "tingkat_urgensi",
        "status_laporan",
        "pelapor",
        "waktu_dibuat",
    )
    list_filter = ("status_laporan", "tingkat_urgensi", "kategori")
    search_fields = ("kode_laporan", "nama_barang", "lokasi_barang", "pelapor__nama_pengguna")


admin.site.register(ReportImage)
admin.site.register(ReportStatusHistory)
admin.site.register(ReportVerification)
admin.site.register(RepairTask)
admin.site.register(Notification)
admin.site.register(AIAnalysis)
admin.site.register(AIDetection)
