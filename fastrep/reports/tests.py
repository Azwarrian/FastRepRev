"""Comprehensive API and model tests for Fast Rep."""
import base64
import datetime as dt
import shutil
import tempfile
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from PIL import Image

from .auth import hash_password
from .models import Notification, Report, ReportCategory, ReportImage, ReportStatusHistory, User


def _make_jpeg_bytes(width=100, height=80) -> bytes:
    buf = BytesIO()
    Image.new("RGB", (width, height), (37, 99, 235)).save(buf, format="JPEG")
    return buf.getvalue()


def _make_data_url(width=100, height=80) -> str:
    b64 = base64.b64encode(_make_jpeg_bytes(width, height)).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


class FastRepAPITests(TestCase):
    def setUp(self):
        self.temp_media = tempfile.mkdtemp(prefix="fastrep_test_media_")
        self.override = override_settings(MEDIA_ROOT=self.temp_media)
        self.override.enable()
        self.client = Client()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.temp_media, ignore_errors=True)

    def test_seed_data_and_health(self):
        res = self.client.get("/api/health/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "ok")

        cats = self.client.get("/api/categories/")
        self.assertEqual(cats.status_code, 200)
        self.assertEqual(len(cats.json()["results"]), 7)
        self.assertTrue(User.objects.filter(nama_pengguna="admin", role="admin").exists())

    def test_register_login_and_report_lifecycle(self):
        # Register user
        reg = self.client.post(
            "/api/auth/register/",
            data={"full": "Sari Wulandari", "name": "sari_w", "password": "secret123"},
            content_type="application/json",
        )
        self.assertEqual(reg.status_code, 201)
        user_token = reg.json()["token"]
        self.assertEqual(reg.json()["user"]["role"], "user")

        # Duplicate username (case-insensitive) fails
        dup = self.client.post(
            "/api/auth/register/",
            data={"full": "Sari Lain", "name": "SARI_W", "password": "secret123"},
            content_type="application/json",
        )
        self.assertEqual(dup.status_code, 409)

        # Create report using data URL (as frontend canvas sends)
        today_str = dt.date.today().isoformat()
        create = self.client.post(
            "/api/reports/",
            data={
                "nama": "Proyektor Epson",
                "kat": "Komputer & elektronik",
                "lokasi": "Ruang 3.2",
                "tgl": today_str,
                "urg": "Tinggi",
                "desk": "Lampu indikator berkedip merah.",
                "foto": _make_data_url(1200, 900),
            },
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {user_token}",
        )
        self.assertEqual(create.status_code, 201)
        rep = create.json()
        self.assertEqual(rep["no"], "FR-0001")
        self.assertEqual(rep["status"], "Menunggu")
        self.assertTrue(rep["foto"].startswith("/media/reports/"))
        self.assertEqual(len(rep["log"]), 1)
        self.assertEqual(rep["log"][0]["note"], "Laporan dibuat")

        # User sees report in dashboard & list
        stats = self.client.get("/api/dashboard/stats/", HTTP_AUTHORIZATION=f"Bearer {user_token}")
        self.assertEqual(stats.status_code, 200)
        self.assertEqual(stats.json()["total"], 1)
        self.assertEqual(stats.json()["menunggu"], 1)

        # User cannot update report status
        forbidden = self.client.patch(
            f"/api/reports/{rep['id']}/status/",
            data={"status": "Diproses", "note": "Coba"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {user_token}",
        )
        self.assertEqual(forbidden.status_code, 403)

        # Login as seeded admin (admin / admin123)
        adm_login = self.client.post(
            "/api/auth/login/",
            data={"name": "admin", "password": "admin123", "role": "admin"},
            content_type="application/json",
        )
        self.assertEqual(adm_login.status_code, 200)
        adm_token = adm_login.json()["token"]

        # Admin updates status + note -> creates history & notification
        upd = self.client.patch(
            f"/api/reports/{rep['id']}/status/",
            data={"status": "Diproses", "note": "Teknisi menuju ruangan."},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm_token}",
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["status"], "Diproses")
        self.assertEqual(len(upd.json()["log"]), 2)
        self.assertEqual(upd.json()["log"][1]["note"], "Teknisi menuju ruangan.")

        # Reporter receives notification
        notifs = self.client.get("/api/notifications/", HTTP_AUTHORIZATION=f"Bearer {user_token}")
        self.assertEqual(notifs.status_code, 200)
        self.assertEqual(len(notifs.json()["results"]), 1)

        # Reporter cannot delete report once Diproses
        del_denied = self.client.delete(
            f"/api/reports/{rep['id']}/",
            HTTP_AUTHORIZATION=f"Bearer {user_token}",
        )
        self.assertEqual(del_denied.status_code, 403)

        # Admin can delete report
        del_ok = self.client.delete(
            f"/api/reports/{rep['id']}/",
            HTTP_AUTHORIZATION=f"Bearer {adm_token}",
        )
        self.assertEqual(del_ok.status_code, 200)
        self.assertFalse(Report.objects.filter(id_laporan=rep["id"]).exists())
        self.assertFalse(ReportImage.objects.filter(laporan_id=rep["id"]).exists())
        self.assertFalse(ReportStatusHistory.objects.filter(laporan_id=rep["id"]).exists())

        # Next created report must NOT reuse FR-0001
        create2 = self.client.post(
            "/api/reports/",
            data={
                "nama": "AC Ruang 501",
                "kat": "AC & pendingin",
                "lokasi": "Ruang 501",
                "tgl": today_str,
                "urg": "Sedang",
                "foto": _make_data_url(),
            },
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {user_token}",
        )
        self.assertEqual(create2.status_code, 201)
        self.assertEqual(create2.json()["no"], "FR-0002")

    def test_multipart_upload_and_legacy_sha256_password(self):
        legacy_user = User.objects.create(
            nama_pengguna="budi_legacy",
            nama_lengkap="Budi Legacy",
            password_hash="50f17f4964dc0e0de7babdb9cadc4838d20d2e1858187ef2234eae67e6688759",
            role="user",
        )
        login = self.client.post(
            "/api/auth/login/",
            data={"name": "budi_legacy", "password": "admin123", "role": "user"},
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 200)
        legacy_user.refresh_from_db()
        self.assertIn("$", legacy_user.password_hash)  # Upgraded to PBKDF2

        token = login.json()["token"]
        img_file = SimpleUploadedFile("rusak.jpg", _make_jpeg_bytes(), content_type="image/jpeg")
        res = self.client.post(
            "/api/reports/",
            data={
                "nama": "Kursi Lab",
                "kat": "Furnitur",
                "lokasi": "Lab 2",
                "tgl": dt.date.today().isoformat(),
                "urg": "Rendah",
                "desk": "Kaki kursi patah",
                "foto": img_file,
            },
            HTTP_AUTHORIZATION=f"Bearer {token}",
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["kat"], "Furnitur")
        self.assertTrue(res.json()["foto"].startswith("/media/reports/"))

    def test_frontend_and_logo_served(self):
        home = self.client.get("/")
        self.assertEqual(home.status_code, 200)
        self.assertContains(home, "Fast Rep")
        logo = self.client.get("/static/logo.jpg")
        self.assertIn(logo.status_code, (200, 304))

    def test_facilities_verifications_tasks_ai_and_session_flow(self):
        # Login via session cookie (browser flow) as admin
        adm = self.client.post(
            "/api/auth/login/",
            data={"name": "admin", "password": "admin123", "role": "admin"},
            content_type="application/json",
        )
        self.assertEqual(adm.status_code, 200)

        # Verify /api/auth/me/ works via session cookie
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["user"]["name"], "admin")

        # Create facility
        fac = self.client.post(
            "/api/facilities/",
            data={"kode": "R-302", "nama": "Ruang Kelas 3.2", "gedung": "Gedung A", "lantai": "3"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm.json()['token']}",
        )
        self.assertEqual(fac.status_code, 201)
        fac_id = fac.json()["id"]

        # Create report linked to facility
        rep_res = self.client.post(
            "/api/reports/",
            data={
                "nama": "AC Split",
                "kat": "AC & pendingin",
                "lokasi": "Ruang 3.2",
                "id_fasilitas": fac_id,
                "tgl": dt.date.today().isoformat(),
                "urg": "Sedang",
                "foto": _make_data_url(),
            },
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm.json()['token']}",
        )
        self.assertEqual(rep_res.status_code, 201)
        rep_id = rep_res.json()["id"]

        # Add verification, repair task, and AI analysis
        ver = self.client.post(
            f"/api/reports/{rep_id}/verifications/",
            data={"metode_verifikasi": "Manual", "hasil_verifikasi": "Valid", "catatan": "Sesuai foto"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm.json()['token']}",
        )
        self.assertEqual(ver.status_code, 201)

        task = self.client.post(
            f"/api/reports/{rep_id}/tasks/",
            data={"status_tugas": "Ditugaskan", "persentase_progres": 25, "tindakan": "Cek freon"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm.json()['token']}",
        )
        self.assertEqual(task.status_code, 201)
        task_upd = self.client.patch(
            f"/api/tasks/{task.json()['id']}/",
            data={"status_tugas": "Selesai", "persentase_progres": 100},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm.json()['token']}",
        )
        self.assertEqual(task_upd.status_code, 200)
        self.assertEqual(task_upd.json()["persentase_progres"], 100)

        ai = self.client.post(
            f"/api/reports/{rep_id}/ai-analyses/",
            data={
                "nama_model": "FastRep-Vision",
                "persentase_kerusakan": 42.5,
                "detections": [{"jenis_kerusakan": "Kebocoran", "tingkat_keparahan": "Sedang", "confidence_score": 0.91}],
            },
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {adm.json()['token']}",
        )
        self.assertEqual(ai.status_code, 201)
        self.assertEqual(len(ai.json()["detections"]), 1)

        # Logout clears session
        out = self.client.post("/api/auth/logout/")
        self.assertEqual(out.status_code, 200)
        me_after = self.client.get("/api/auth/me/")
        self.assertIsNone(me_after.json()["user"])
