"""REST API views and SPA entry view for Fast Rep."""
import datetime as dt
import json
from typing import Any, Dict

from django.db import transaction
from django.db.models import Prefetch, Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from .auth import (
    api_admin_required,
    api_login_required,
    create_access_token,
    get_request_user,
    hash_password,
    is_admin_role,
    login_session,
    logout_session,
    verify_password,
)
from .db_utils import (
    delete_stored_image,
    generate_report_code,
    save_report_image_from_data_url,
    save_report_image_from_upload,
)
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
from .serializers import (
    USERNAME_RE,
    VALID_STATUSES,
    VALID_URGENCIES,
    serialize_ai_analysis,
    serialize_category,
    serialize_damage_category,
    serialize_facility,
    serialize_notification,
    serialize_repair_task,
    serialize_report,
    serialize_user,
    serialize_verification,
)


def _json_body(request) -> Dict[str, Any]:
    if not request.body:
        return {}
    try:
        data = json.loads(request.body.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {}


def _error(message: str, status: int = 400, **extra) -> JsonResponse:
    payload = {"detail": message, **extra}
    return JsonResponse(payload, status=status)


def _reports_queryset(user: User):
    qs = Report.objects.select_related("pelapor", "kategori", "fasilitas").prefetch_related(
        Prefetch("images", queryset=ReportImage.objects.order_by("id_foto")),
        Prefetch("history", queryset=ReportStatusHistory.objects.select_related("pengubah").order_by("diubah_pada", "id_riwayat")),
    )
    if not is_admin_role(user):
        qs = qs.filter(pelapor=user)
    return qs


@ensure_csrf_cookie
def index_view(request):
    """Serve the Fast Rep Single Page Application."""
    return render(request, "index.html")


@require_http_methods(["GET"])
def health_view(request):
    """Lightweight health check endpoint."""
    return JsonResponse({"status": "ok", "service": "fastrep-api"})


# ===== AUTHENTICATION ENDPOINTS =====


@require_http_methods(["POST"])
def auth_register_view(request):
    data = _json_body(request)
    full = str(data.get("full") or data.get("nama_lengkap") or "").strip()
    username = str(data.get("name") or data.get("username") or data.get("nama_pengguna") or "").strip()
    password = str(data.get("password") or "")
    nomor_identitas = str(data.get("nomor_identitas") or "").strip() or None

    if len(full) < 3 or len(full) > 100:
        return _error("Nama lengkap minimal 3 karakter.")
    if not USERNAME_RE.match(username):
        return _error("Username 3–20 karakter: huruf, angka, titik, atau garis bawah.")
    if len(password) < 6:
        return _error("Password minimal 6 karakter.")
    if User.objects.filter(nama_pengguna__iexact=username).exists():
        return _error("Username sudah dipakai. Pilih username lain.", status=409)

    user = User.objects.create(
        nama_pengguna=username,
        nama_lengkap=full,
        password_hash=hash_password(password),
        role=User.ROLE_USER,
        nomor_identitas=nomor_identitas,
    )
    login_session(request, user)
    token = create_access_token(user)
    return JsonResponse(
        {
            "user": serialize_user(user, report_count=0),
            "token": token,
        },
        status=201,
    )


@require_http_methods(["POST"])
def auth_login_view(request):
    data = _json_body(request)
    username = str(data.get("name") or data.get("username") or data.get("nama_pengguna") or "").strip()
    password = str(data.get("password") or "")
    requested_role = str(data.get("role") or "").strip()

    if not username or not password:
        return _error("Isi username dan password.")

    user = User.objects.filter(nama_pengguna__iexact=username, is_active=True).first()
    if not user or not verify_password(password, user.password_hash):
        return _error("Username, password, atau peran tidak sesuai.", status=401)

    if requested_role:
        # Match UI toggle: 'user' or 'admin' (admin toggle also allows petugas/kaprodi if needed)
        if requested_role == User.ROLE_USER and user.role != User.ROLE_USER:
            return _error("Username, password, atau peran tidak sesuai.", status=401)
        if requested_role == User.ROLE_ADMIN and user.role not in {
            User.ROLE_ADMIN,
            User.ROLE_PETUGAS,
            User.ROLE_KAPRODI,
        }:
            return _error("Username, password, atau peran tidak sesuai.", status=401)

    # Upgrade legacy SHA-256 hash silently to PBKDF2 upon successful login
    if "$" not in user.password_hash:
        user.password_hash = hash_password(password)
        user.save(update_fields=["password_hash"])

    login_session(request, user)
    token = create_access_token(user)
    count = Report.objects.count() if is_admin_role(user) else Report.objects.filter(pelapor=user).count()
    return JsonResponse({"user": serialize_user(user, report_count=count), "token": token})


@require_http_methods(["POST"])
def auth_logout_view(request):
    logout_session(request)
    return JsonResponse({"detail": "Berhasil keluar."})


@require_http_methods(["GET"])
def auth_me_view(request):
    user = get_request_user(request)
    if not user:
        return JsonResponse({"user": None}, status=200)
    count = Report.objects.count() if is_admin_role(user) else Report.objects.filter(pelapor=user).count()
    return JsonResponse({"user": serialize_user(user, report_count=count)})


# ===== REFERENCE DATA ENDPOINTS =====


@require_http_methods(["GET"])
def categories_list_view(request):
    cats = ReportCategory.objects.order_by("urutan", "id_kategori")
    return JsonResponse({"results": [serialize_category(c) for c in cats]})


@require_http_methods(["GET"])
def damage_categories_list_view(request):
    items = DamageCategory.objects.order_by("id_jenis_kerusakan")
    return JsonResponse({"results": [serialize_damage_category(d) for d in items]})


@require_http_methods(["GET", "POST"])
def facilities_view(request):
    if request.method == "GET":
        qs = Facility.objects.filter(is_active=True).order_by("kode_fasilitas")
        return JsonResponse({"results": [serialize_facility(f) for f in qs]})

    user = get_request_user(request)
    if not user:
        return _error("Autentikasi diperlukan.", status=401)
    if not is_admin_role(user):
        return _error("Hanya admin yang dapat menambah fasilitas.", status=403)

    data = _json_body(request)
    kode = str(data.get("kode") or data.get("kode_fasilitas") or "").strip()
    nama = str(data.get("nama") or data.get("nama_fasilitas") or "").strip()
    if not kode or not nama:
        return _error("kode_fasilitas dan nama_fasilitas wajib diisi.")
    if Facility.objects.filter(kode_fasilitas=kode).exists():
        return _error("kode_fasilitas sudah terdaftar.", status=409)

    fac = Facility.objects.create(
        kode_fasilitas=kode[:20],
        nama_fasilitas=nama[:100],
        gedung=str(data.get("gedung") or "")[:50] or None,
        lantai=str(data.get("lantai") or "")[:10] or None,
        lokasi_detail=str(data.get("lokasi_detail") or "") or None,
    )
    return JsonResponse(serialize_facility(fac), status=201)


# ===== DASHBOARD & REPORTS REST API =====


@api_login_required
@require_http_methods(["GET"])
def dashboard_stats_view(request):
    user = request.api_user
    qs = _reports_queryset(user)
    total = qs.count()
    menunggu = qs.filter(status_laporan=Report.STATUS_WAIT).count()
    diproses = qs.filter(status_laporan=Report.STATUS_PROG).count()
    selesai = qs.filter(status_laporan=Report.STATUS_DONE).count()

    if is_admin_role(user):
        # Match frontend rHome: pending/in-progress sorted by urgency desc (Tinggi > Sedang > Rendah) then oldest first
        urgency_rank = {Report.URGENCY_HIGH: 2, Report.URGENCY_MED: 1, Report.URGENCY_LOW: 0}
        pending = list(qs.exclude(status_laporan=Report.STATUS_DONE))
        pending.sort(key=lambda r: (-urgency_rank.get(r.tingkat_urgensi, 1), r.waktu_dibuat))
        recent = pending[:5]
    else:
        recent = list(qs.order_by("-waktu_dibuat")[:5])

    return JsonResponse(
        {
            "total": total,
            "menunggu": menunggu,
            "diproses": diproses,
            "selesai": selesai,
            "recent": [serialize_report(r) for r in recent],
        }
    )


@api_login_required
@require_http_methods(["GET", "POST"])
def reports_list_create_view(request):
    user = request.api_user

    if request.method == "GET":
        qs = _reports_queryset(user)
        status_filter = request.GET.get("status", "").strip()
        if status_filter and status_filter != "Semua":
            if status_filter not in VALID_STATUSES:
                return _error("Filter status tidak valid.")
            qs = qs.filter(status_laporan=status_filter)

        urg_filter = request.GET.get("urgensi", "").strip()
        if urg_filter:
            qs = qs.filter(tingkat_urgensi=urg_filter)

        search = request.GET.get("q", "").strip()
        if search:
            qs = qs.filter(
                Q(nama_barang__icontains=search)
                | Q(lokasi_barang__icontains=search)
                | Q(kode_laporan__icontains=search)
                | Q(kategori__nama_kategori__icontains=search)
                | Q(pelapor__nama_pengguna__icontains=search)
                | Q(deskripsi_kerusakan__icontains=search)
            )

        reports = qs.order_by("-waktu_dibuat")
        return JsonResponse({"results": [serialize_report(r) for r in reports]})

    # POST: Create report (supports multipart/form-data OR JSON with base64 data URL)
    if request.content_type and request.content_type.startswith("multipart/form-data"):
        data = request.POST
        uploaded_file = request.FILES.get("foto") or request.FILES.get("image")
        foto_data_url = data.get("foto", "")
    else:
        data = _json_body(request)
        uploaded_file = None
        foto_data_url = data.get("foto", "")

    nama = str(data.get("nama") or data.get("nama_barang") or "").strip()
    kat_input = data.get("kat") or data.get("kategori") or data.get("id_kategori")
    lokasi = str(data.get("lokasi") or data.get("lokasi_barang") or "").strip()
    tgl_str = str(data.get("tgl") or data.get("tanggal_kerusakan") or "").strip()
    urg = str(data.get("urg") or data.get("tingkat_urgensi") or Report.URGENCY_MED).strip()
    desk = str(data.get("desk") or data.get("deskripsi_kerusakan") or "").strip()
    fasilitas_id = data.get("id_fasilitas") or data.get("fasilitas_id")

    if not nama:
        return _error("Nama barang wajib diisi.")
    if len(nama) > 80:
        return _error("Nama barang maksimal 80 karakter.")
    if not lokasi:
        return _error("Lokasi wajib diisi.")
    if len(lokasi) > 80:
        return _error("Lokasi maksimal 80 karakter.")

    # Resolve category by id or name
    category = None
    if isinstance(kat_input, int) or (isinstance(kat_input, str) and kat_input.isdigit()):
        category = ReportCategory.objects.filter(id_kategori=int(kat_input)).first()
    elif kat_input:
        category = ReportCategory.objects.filter(nama_kategori__iexact=str(kat_input).strip()).first()
    if not category:
        return _error("Kategori barang tidak valid atau wajib dipilih.")

    # Validate date
    today_date = dt.date.today()
    if not tgl_str:
        tgl_date = today_date
    else:
        try:
            tgl_date = dt.date.fromisoformat(tgl_str)
        except ValueError:
            return _error("Format tanggal kerusakan harus YYYY-MM-DD.")
    if tgl_date > today_date:
        return _error("Tanggal kerusakan tidak boleh di masa depan.")

    if urg not in VALID_URGENCIES:
        return _error("Tingkat urgensi harus Rendah, Sedang, atau Tinggi.")
    if len(desk) > 300:
        return _error("Deskripsi kerusakan maksimal 300 karakter.")

    facility = None
    if fasilitas_id:
        facility = Facility.objects.filter(id_fasilitas=fasilitas_id, is_active=True).first()
        if not facility:
            return _error("Fasilitas tidak ditemukan.")

    # Validate & save uploaded image BEFORE DB commit; clean up on DB error
    if not uploaded_file and not foto_data_url:
        return _error("Unggah foto kerusakan terlebih dahulu.")

    try:
        if uploaded_file:
            storage_key, nama_file, mime_type, ukuran_byte = save_report_image_from_upload(uploaded_file)
        else:
            storage_key, nama_file, mime_type, ukuran_byte = save_report_image_from_data_url(foto_data_url)
    except ValueError as exc:
        return _error(str(exc))

    try:
        with transaction.atomic():
            kode = generate_report_code()
            report = Report.objects.create(
                kode_laporan=kode,
                pelapor=user,
                kategori=category,
                fasilitas=facility,
                nama_barang=nama,
                lokasi_barang=lokasi,
                tanggal_kerusakan=tgl_date,
                tingkat_urgensi=urg,
                deskripsi_kerusakan=desk,
                status_laporan=Report.STATUS_WAIT,
            )
            ReportImage.objects.create(
                laporan=report,
                storage_key=storage_key,
                nama_file=nama_file,
                mime_type=mime_type,
                ukuran_byte=ukuran_byte,
                status_kualitas="Baik",
            )
            # PostgreSQL schema.sql trigger trg_reports_riwayat_awal inserts the initial row;
            # on SQLite (or DB without triggers), insert it here.
            if not ReportStatusHistory.objects.filter(laporan=report).exists():
                ReportStatusHistory.objects.create(
                    laporan=report,
                    pengubah=user,
                    status_sebelum=None,
                    status_sesudah=Report.STATUS_WAIT,
                    catatan="Laporan dibuat",
                    diubah_pada=report.waktu_dibuat,
                )
    except Exception:
        delete_stored_image(storage_key)
        raise

    report = _reports_queryset(user).get(id_laporan=report.id_laporan)
    return JsonResponse(serialize_report(report, include_details=True), status=201)


@api_login_required
@require_http_methods(["GET", "PATCH", "DELETE"])
def report_detail_view(request, report_id: int):
    user = request.api_user
    report = get_object_or_404(
        Report.objects.select_related("pelapor", "kategori", "fasilitas").prefetch_related(
            "images__analyses__detections__jenis_kerusakan",
            Prefetch("history", queryset=ReportStatusHistory.objects.select_related("pengubah").order_by("diubah_pada", "id_riwayat")),
            Prefetch("verifications", queryset=ReportVerification.objects.select_related("verifikator")),
            Prefetch("repair_tasks", queryset=RepairTask.objects.select_related("petugas", "pemberi_tugas")),
        ),
        id_laporan=report_id,
    )

    if not is_admin_role(user) and report.pelapor_id != user.id_user:
        return _error("Anda tidak memiliki akses ke laporan ini.", status=403)

    if request.method == "GET":
        return JsonResponse(serialize_report(report, include_details=True))

    if request.method == "PATCH":
        if not is_admin_role(user):
            return _error("Hanya admin yang dapat memperbarui status laporan.", status=403)
        return _apply_status_update(request, report, user)

    # DELETE
    if not is_admin_role(user) and report.status_laporan != Report.STATUS_WAIT:
        return _error("Laporan yang sudah diproses atau selesai tidak dapat dihapus.", status=403)

    image_keys = list(report.images.values_list("storage_key", flat=True))
    report.delete()
    for key in image_keys:
        delete_stored_image(key)
    return JsonResponse({"detail": "Laporan dihapus."}, status=200)


@api_admin_required
@require_http_methods(["PATCH", "POST"])
def report_status_update_view(request, report_id: int):
    report = get_object_or_404(Report, id_laporan=report_id)
    return _apply_status_update(request, report, request.api_user)


def _apply_status_update(request, report: Report, admin_user: User) -> JsonResponse:
    data = _json_body(request)
    new_status = str(data.get("status") or data.get("status_laporan") or report.status_laporan).strip()
    note = str(data.get("note") or data.get("catatan") or "").strip()

    if new_status not in VALID_STATUSES:
        return _error("Status harus Menunggu, Diproses, atau Selesai.")
    if len(note) > 200:
        return _error("Catatan untuk pelapor maksimal 200 karakter.")
    if new_status == report.status_laporan and not note:
        return _error("Belum ada perubahan.")

    old_status = report.status_laporan
    with transaction.atomic():
        ReportStatusHistory.objects.create(
            laporan=report,
            pengubah=admin_user,
            status_sebelum=old_status,
            status_sesudah=new_status,
            catatan=note or None,
        )
        report.status_laporan = new_status
        report.save(update_fields=["status_laporan", "updated_at"])

        if report.pelapor_id != admin_user.id_user:
            notif_msg = f"Status laporan {report.kode_laporan} ({report.nama_barang}) berubah menjadi {new_status}."
            if note:
                notif_msg += f" Catatan: {note}"
            Notification.objects.create(
                penerima=report.pelapor,
                laporan=report,
                judul=f"Pembaruan Status {report.kode_laporan}",
                pesan=notif_msg,
            )

    refreshed = _reports_queryset(admin_user).get(id_laporan=report.id_laporan)
    return JsonResponse(serialize_report(refreshed, include_details=True))


# ===== EXTRA WORKFLOW ENDPOINTS (VERIFICATIONS, REPAIR TASKS, AI ANALYSES, NOTIFICATIONS) =====


@api_login_required
@require_http_methods(["GET", "POST"])
def report_verifications_view(request, report_id: int):
    report = get_object_or_404(Report, id_laporan=report_id)
    user = request.api_user
    if not is_admin_role(user) and report.pelapor_id != user.id_user:
        return _error("Akses ditolak.", status=403)

    if request.method == "GET":
        items = report.verifications.select_related("verifikator").order_by("-diverifikasi_pada")
        return JsonResponse({"results": [serialize_verification(v) for v in items]})

    if not is_admin_role(user):
        return _error("Hanya admin yang dapat memverifikasi laporan.", status=403)

    data = _json_body(request)
    v = ReportVerification.objects.create(
        laporan=report,
        verifikator=user,
        metode_verifikasi=str(data.get("metode_verifikasi") or "Manual")[:30],
        hasil_verifikasi=str(data.get("hasil_verifikasi") or "Valid")[:20],
        catatan=str(data.get("catatan") or "") or None,
    )
    return JsonResponse(serialize_verification(v), status=201)


@api_login_required
@require_http_methods(["GET", "POST"])
def report_tasks_view(request, report_id: int):
    report = get_object_or_404(Report, id_laporan=report_id)
    user = request.api_user
    if not is_admin_role(user) and report.pelapor_id != user.id_user:
        return _error("Akses ditolak.", status=403)

    if request.method == "GET":
        tasks = report.repair_tasks.select_related("petugas", "pemberi_tugas").order_by("-ditugaskan_pada")
        return JsonResponse({"results": [serialize_repair_task(t) for t in tasks]})

    if not is_admin_role(user):
        return _error("Hanya admin/petugas yang dapat menugaskan perbaikan.", status=403)

    data = _json_body(request)
    petugas_id = data.get("id_petugas")
    petugas = User.objects.filter(id_user=petugas_id).first() if petugas_id else user
    if not petugas:
        return _error("Petugas tidak ditemukan.")

    progres = int(data.get("persentase_progres") or 0)
    if not 0 <= progres <= 100:
        return _error("persentase_progres harus 0–100.")

    task = RepairTask.objects.create(
        laporan=report,
        petugas=petugas,
        pemberi_tugas=user,
        status_tugas=str(data.get("status_tugas") or "Ditugaskan")[:20],
        persentase_progres=progres,
        tindakan=str(data.get("tindakan") or "") or None,
    )
    return JsonResponse(serialize_repair_task(task), status=201)


@api_admin_required
@require_http_methods(["PATCH"])
def repair_task_detail_view(request, task_id: int):
    task = get_object_or_404(RepairTask, id_tugas=task_id)
    data = _json_body(request)
    if "status_tugas" in data:
        task.status_tugas = str(data["status_tugas"])[:20]
    if "persentase_progres" in data:
        progres = int(data["persentase_progres"])
        if not 0 <= progres <= 100:
            return _error("persentase_progres harus 0–100.")
        task.persentase_progres = progres
    if "tindakan" in data:
        task.tindakan = str(data["tindakan"] or "") or None
    if task.status_tugas.lower() == "selesai" and not task.selesai_pada:
        task.selesai_pada = timezone.now()
    task.save()
    return JsonResponse(serialize_repair_task(task))


@api_login_required
@require_http_methods(["GET", "POST"])
def report_ai_analyses_view(request, report_id: int):
    report = get_object_or_404(Report, id_laporan=report_id)
    user = request.api_user
    if not is_admin_role(user) and report.pelapor_id != user.id_user:
        return _error("Akses ditolak.", status=403)

    if request.method == "GET":
        analyses = AIAnalysis.objects.filter(foto__laporan=report).prefetch_related(
            "detections__jenis_kerusakan"
        )
        return JsonResponse({"results": [serialize_ai_analysis(a) for a in analyses]})

    if not is_admin_role(user):
        return _error("Hanya admin/sistem yang dapat menyimpan hasil analisis AI.", status=403)

    data = _json_body(request)
    foto_id = data.get("id_foto")
    foto = report.images.filter(id_foto=foto_id).first() if foto_id else report.images.first()
    if not foto:
        return _error("Foto laporan tidak ditemukan.")

    with transaction.atomic():
        analysis = AIAnalysis.objects.create(
            foto=foto,
            nama_model=str(data.get("nama_model") or "FastRep-Vision")[:50],
            versi_model=str(data.get("versi_model") or "1.0")[:20],
            status_proses=str(data.get("status_proses") or "Selesai")[:20],
            persentase_kerusakan=data.get("persentase_kerusakan"),
            hasil_json=data.get("hasil_json"),
        )
        for det in data.get("detections") or []:
            dc_id = det.get("id_jenis_kerusakan")
            dc_name = det.get("jenis_kerusakan")
            dc = (
                DamageCategory.objects.filter(id_jenis_kerusakan=dc_id).first()
                if dc_id
                else DamageCategory.objects.filter(nama_jenis__iexact=str(dc_name or "")).first()
            )
            if dc:
                AIDetection.objects.create(
                    analisis=analysis,
                    jenis_kerusakan=dc,
                    tingkat_keparahan=str(det.get("tingkat_keparahan") or "")[:20] or None,
                    confidence_score=det.get("confidence_score"),
                    bounding_box=det.get("bounding_box"),
                )
    return JsonResponse(serialize_ai_analysis(analysis), status=201)


@api_login_required
@require_http_methods(["GET"])
def notifications_list_view(request):
    items = Notification.objects.filter(penerima=request.api_user).select_related("laporan")
    return JsonResponse({"results": [serialize_notification(n) for n in items]})


@api_login_required
@require_http_methods(["POST"])
def notification_read_view(request, notif_id: int):
    notif = get_object_or_404(Notification, id_notifikasi=notif_id, penerima=request.api_user)
    if not notif.dibaca_pada:
        notif.dibaca_pada = timezone.now()
        notif.save(update_fields=["dibaca_pada"])
    return JsonResponse(serialize_notification(notif))
