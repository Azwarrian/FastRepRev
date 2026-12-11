"""Django ORM models matching database/schema.sql table-for-table and column-for-column."""
import datetime as dt

from django.db import models
from django.utils import timezone


class User(models.Model):
    ROLE_USER = "user"
    ROLE_ADMIN = "admin"
    ROLE_PETUGAS = "petugas"
    ROLE_KAPRODI = "kaprodi"
    ROLE_CHOICES = [
        (ROLE_USER, "Pengguna"),
        (ROLE_ADMIN, "Admin"),
        (ROLE_PETUGAS, "Petugas"),
        (ROLE_KAPRODI, "Kaprodi"),
    ]

    id_user = models.AutoField(primary_key=True, db_column="id_user")
    nama_pengguna = models.CharField(max_length=20, db_column="nama_pengguna")
    nama_lengkap = models.CharField(max_length=100, db_column="nama_lengkap")
    password_hash = models.TextField(db_column="password_hash")
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_USER, db_column="role")
    nomor_identitas = models.CharField(max_length=30, null=True, blank=True, db_column="nomor_identitas")
    is_active = models.BooleanField(default=True, db_column="is_active")
    created_at = models.DateTimeField(default=timezone.now, db_column="created_at")

    class Meta:
        db_table = "users"
        verbose_name = "Pengguna"
        verbose_name_plural = "Pengguna"

    def __str__(self) -> str:
        return f"{self.nama_pengguna} ({self.role})"


class Facility(models.Model):
    id_fasilitas = models.AutoField(primary_key=True, db_column="id_fasilitas")
    kode_fasilitas = models.CharField(max_length=20, unique=True, db_column="kode_fasilitas")
    nama_fasilitas = models.CharField(max_length=100, db_column="nama_fasilitas")
    gedung = models.CharField(max_length=50, null=True, blank=True, db_column="gedung")
    lantai = models.CharField(max_length=10, null=True, blank=True, db_column="lantai")
    lokasi_detail = models.TextField(null=True, blank=True, db_column="lokasi_detail")
    is_active = models.BooleanField(default=True, db_column="is_active")

    class Meta:
        db_table = "facilities"
        verbose_name = "Fasilitas"
        verbose_name_plural = "Fasilitas"

    def __str__(self) -> str:
        return f"{self.kode_fasilitas} - {self.nama_fasilitas}"


class ReportCategory(models.Model):
    id_kategori = models.AutoField(primary_key=True, db_column="id_kategori")
    nama_kategori = models.CharField(max_length=50, unique=True, db_column="nama_kategori")
    ikon = models.CharField(max_length=10, null=True, blank=True, db_column="ikon")
    urutan = models.SmallIntegerField(default=0, db_column="urutan")

    class Meta:
        db_table = "report_categories"
        ordering = ["urutan", "id_kategori"]
        verbose_name = "Kategori Laporan"
        verbose_name_plural = "Kategori Laporan"

    def __str__(self) -> str:
        return self.nama_kategori


class DamageCategory(models.Model):
    id_jenis_kerusakan = models.AutoField(primary_key=True, db_column="id_jenis_kerusakan")
    nama_jenis = models.CharField(max_length=50, unique=True, db_column="nama_jenis")
    deskripsi = models.TextField(null=True, blank=True, db_column="deskripsi")

    class Meta:
        db_table = "damage_categories"
        verbose_name = "Jenis Kerusakan"
        verbose_name_plural = "Jenis Kerusakan"

    def __str__(self) -> str:
        return self.nama_jenis


class Report(models.Model):
    URGENCY_LOW = "Rendah"
    URGENCY_MED = "Sedang"
    URGENCY_HIGH = "Tinggi"
    URGENCY_CHOICES = [
        (URGENCY_LOW, "Rendah"),
        (URGENCY_MED, "Sedang"),
        (URGENCY_HIGH, "Tinggi"),
    ]

    STATUS_WAIT = "Menunggu"
    STATUS_PROG = "Diproses"
    STATUS_DONE = "Selesai"
    STATUS_CHOICES = [
        (STATUS_WAIT, "Menunggu"),
        (STATUS_PROG, "Diproses"),
        (STATUS_DONE, "Selesai"),
    ]

    id_laporan = models.AutoField(primary_key=True, db_column="id_laporan")
    kode_laporan = models.CharField(max_length=30, unique=True, db_column="kode_laporan")
    pelapor = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        db_column="id_pelapor",
        related_name="reports",
    )
    kategori = models.ForeignKey(
        ReportCategory,
        on_delete=models.PROTECT,
        db_column="id_kategori",
        related_name="reports",
    )
    fasilitas = models.ForeignKey(
        Facility,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column="id_fasilitas",
        related_name="reports",
    )
    nama_barang = models.CharField(max_length=80, db_column="nama_barang")
    lokasi_barang = models.CharField(max_length=80, db_column="lokasi_barang")
    tanggal_kerusakan = models.DateField(default=dt.date.today, db_column="tanggal_kerusakan")
    tingkat_urgensi = models.CharField(
        max_length=10,
        choices=URGENCY_CHOICES,
        default=URGENCY_MED,
        db_column="tingkat_urgensi",
    )
    deskripsi_kerusakan = models.CharField(
        max_length=300,
        default="",
        blank=True,
        db_column="deskripsi_kerusakan",
    )
    status_laporan = models.CharField(
        max_length=30,
        choices=STATUS_CHOICES,
        default=STATUS_WAIT,
        db_column="status_laporan",
    )
    waktu_dibuat = models.DateTimeField(default=timezone.now, db_column="waktu_dibuat")
    updated_at = models.DateTimeField(auto_now=True, db_column="updated_at")

    class Meta:
        db_table = "reports"
        ordering = ["-waktu_dibuat"]
        indexes = [
            models.Index(fields=["pelapor", "status_laporan"], name="idx_reports_pelapor_status"),
            models.Index(fields=["status_laporan"], name="idx_reports_status"),
            models.Index(fields=["-waktu_dibuat"], name="idx_reports_dibuat"),
        ]
        verbose_name = "Laporan"
        verbose_name_plural = "Laporan"

    def __str__(self) -> str:
        return f"{self.kode_laporan} - {self.nama_barang}"


class ReportImage(models.Model):
    id_foto = models.AutoField(primary_key=True, db_column="id_foto")
    laporan = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        db_column="id_laporan",
        related_name="images",
    )
    storage_key = models.TextField(db_column="storage_key")
    nama_file = models.CharField(max_length=255, null=True, blank=True, db_column="nama_file")
    mime_type = models.CharField(max_length=50, default="image/jpeg", null=True, blank=True, db_column="mime_type")
    ukuran_byte = models.BigIntegerField(null=True, blank=True, db_column="ukuran_byte")
    status_kualitas = models.CharField(max_length=20, null=True, blank=True, db_column="status_kualitas")
    diunggah_pada = models.DateTimeField(default=timezone.now, db_column="diunggah_pada")

    class Meta:
        db_table = "report_images"
        verbose_name = "Foto Laporan"
        verbose_name_plural = "Foto Laporan"


class AIAnalysis(models.Model):
    id_analisis = models.AutoField(primary_key=True, db_column="id_analisis")
    foto = models.ForeignKey(
        ReportImage,
        on_delete=models.CASCADE,
        db_column="id_foto",
        related_name="analyses",
    )
    nama_model = models.CharField(max_length=50, null=True, blank=True, db_column="nama_model")
    versi_model = models.CharField(max_length=20, null=True, blank=True, db_column="versi_model")
    status_proses = models.CharField(max_length=20, null=True, blank=True, db_column="status_proses")
    persentase_kerusakan = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True, db_column="persentase_kerusakan"
    )
    hasil_json = models.JSONField(null=True, blank=True, db_column="hasil_json")
    dianalisis_pada = models.DateTimeField(default=timezone.now, db_column="dianalisis_pada")

    class Meta:
        db_table = "ai_analyses"
        verbose_name = "Analisis AI"
        verbose_name_plural = "Analisis AI"


class AIDetection(models.Model):
    id_deteksi = models.AutoField(primary_key=True, db_column="id_deteksi")
    analisis = models.ForeignKey(
        AIAnalysis,
        on_delete=models.CASCADE,
        db_column="id_analisis",
        related_name="detections",
    )
    jenis_kerusakan = models.ForeignKey(
        DamageCategory,
        on_delete=models.PROTECT,
        db_column="id_jenis_kerusakan",
        related_name="detections",
    )
    tingkat_keparahan = models.CharField(max_length=20, null=True, blank=True, db_column="tingkat_keparahan")
    confidence_score = models.DecimalField(
        max_digits=5, decimal_places=4, null=True, blank=True, db_column="confidence_score"
    )
    bounding_box = models.JSONField(null=True, blank=True, db_column="bounding_box")

    class Meta:
        db_table = "ai_detections"
        verbose_name = "Deteksi AI"
        verbose_name_plural = "Deteksi AI"


class ReportVerification(models.Model):
    id_verifikasi = models.AutoField(primary_key=True, db_column="id_verifikasi")
    laporan = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        db_column="id_laporan",
        related_name="verifications",
    )
    verifikator = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column="id_verifikator",
        related_name="verifications",
    )
    metode_verifikasi = models.CharField(max_length=30, null=True, blank=True, db_column="metode_verifikasi")
    hasil_verifikasi = models.CharField(max_length=20, null=True, blank=True, db_column="hasil_verifikasi")
    catatan = models.TextField(null=True, blank=True, db_column="catatan")
    diverifikasi_pada = models.DateTimeField(default=timezone.now, db_column="diverifikasi_pada")

    class Meta:
        db_table = "report_verifications"
        verbose_name = "Verifikasi Laporan"
        verbose_name_plural = "Verifikasi Laporan"


class ReportStatusHistory(models.Model):
    id_riwayat = models.AutoField(primary_key=True, db_column="id_riwayat")
    laporan = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        db_column="id_laporan",
        related_name="history",
    )
    pengubah = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column="id_pengubah",
        related_name="status_changes",
    )
    status_sebelum = models.CharField(max_length=30, null=True, blank=True, db_column="status_sebelum")
    status_sesudah = models.CharField(max_length=30, db_column="status_sesudah")
    catatan = models.CharField(max_length=200, null=True, blank=True, db_column="catatan")
    diubah_pada = models.DateTimeField(default=timezone.now, db_column="diubah_pada")

    class Meta:
        db_table = "report_status_history"
        ordering = ["diubah_pada", "id_riwayat"]
        verbose_name = "Riwayat Status Laporan"
        verbose_name_plural = "Riwayat Status Laporan"


class RepairTask(models.Model):
    id_tugas = models.AutoField(primary_key=True, db_column="id_tugas")
    laporan = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        db_column="id_laporan",
        related_name="repair_tasks",
    )
    petugas = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        db_column="id_petugas",
        related_name="assigned_tasks",
    )
    pemberi_tugas = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        db_column="id_pemberi_tugas",
        related_name="delegated_tasks",
    )
    status_tugas = models.CharField(max_length=20, default="Ditugaskan", db_column="status_tugas")
    persentase_progres = models.SmallIntegerField(default=0, db_column="persentase_progres")
    tindakan = models.TextField(null=True, blank=True, db_column="tindakan")
    ditugaskan_pada = models.DateTimeField(default=timezone.now, db_column="ditugaskan_pada")
    mulai_pada = models.DateTimeField(null=True, blank=True, db_column="mulai_pada")
    selesai_pada = models.DateTimeField(null=True, blank=True, db_column="selesai_pada")

    class Meta:
        db_table = "repair_tasks"
        verbose_name = "Tugas Perbaikan"
        verbose_name_plural = "Tugas Perbaikan"


class Notification(models.Model):
    id_notifikasi = models.AutoField(primary_key=True, db_column="id_notifikasi")
    penerima = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        db_column="id_penerima",
        related_name="notifications",
    )
    laporan = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        db_column="id_laporan",
        related_name="notifications",
    )
    judul = models.CharField(max_length=100, db_column="judul")
    pesan = models.TextField(db_column="pesan")
    dibuat_pada = models.DateTimeField(default=timezone.now, db_column="dibuat_pada")
    dibaca_pada = models.DateTimeField(null=True, blank=True, db_column="dibaca_pada")

    class Meta:
        db_table = "notifications"
        ordering = ["-dibuat_pada"]
        verbose_name = "Notifikasi"
        verbose_name_plural = "Notifikasi"


class ReportSequence(models.Model):
    """Monotonic sequence fallback for SQLite so deleted report codes are never reused."""

    name = models.CharField(max_length=50, primary_key=True)
    last_value = models.BigIntegerField(default=0)

    class Meta:
        db_table = "report_sequence"
