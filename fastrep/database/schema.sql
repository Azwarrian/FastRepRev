-- Fast Rep | Layanan Pelaporan Fasilitas Rusak | PostgreSQL 11+
-- Skema disesuaikan dengan index.html (alur: masuk/daftar -> buat laporan -> pantau & tindak lanjut admin)

-- ===== Pembuat nomor tiket: FR-0001, FR-0002, ... (tidak dipakai ulang setelah laporan dihapus) =====
CREATE SEQUENCE report_code_seq START 1;

CREATE FUNCTION fn_kode_laporan() RETURNS TEXT
LANGUAGE sql VOLATILE AS $$
  SELECT 'FR-' || CASE WHEN n < 10000 THEN LPAD(n::TEXT, 4, '0') ELSE n::TEXT END
  FROM (SELECT nextval('report_code_seq') AS n) s
$$;

-- ===== Tabel =====

CREATE TABLE users (
  id_user         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nama_pengguna   VARCHAR(20) NOT NULL
    CHECK (nama_pengguna ~ '^[A-Za-z0-9_.]{3,20}$'),        -- aturan username di form daftar
  nama_lengkap    VARCHAR(100) NOT NULL
    CHECK (char_length(btrim(nama_lengkap)) >= 3),          -- "Nama lengkap" min. 3 karakter
  password_hash   TEXT NOT NULL,
  role            VARCHAR(20) NOT NULL DEFAULT 'user'
    CHECK (role IN ('user','admin','petugas','kaprodi')),   -- UI saat ini hanya memakai user & admin
  nomor_identitas VARCHAR(30),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMP NOT NULL DEFAULT NOW()          -- "Bergabung ..." di halaman Profil
);
-- Username tidak membedakan huruf besar/kecil (sama seperti login & daftar di UI)
CREATE UNIQUE INDEX ux_users_nama_pengguna ON users (LOWER(nama_pengguna));

CREATE TABLE facilities (
  id_fasilitas   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode_fasilitas VARCHAR(20) NOT NULL UNIQUE,
  nama_fasilitas VARCHAR(100) NOT NULL,
  gedung         VARCHAR(50),
  lantai         VARCHAR(10),
  lokasi_detail  TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE
);

-- Kategori barang pada dropdown "Kategori" (Listrik, AC & pendingin, ...)
CREATE TABLE report_categories (
  id_kategori   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nama_kategori VARCHAR(50) NOT NULL UNIQUE,
  ikon          VARCHAR(10),                                -- emoji pada daftar laporan
  urutan        SMALLINT NOT NULL DEFAULT 0                 -- urutan tampil di dropdown
);

-- Jenis kerusakan hasil deteksi AI (terpisah dari kategori barang di atas)
CREATE TABLE damage_categories (
  id_jenis_kerusakan INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nama_jenis         VARCHAR(50) NOT NULL UNIQUE,
  deskripsi          TEXT
);

CREATE TABLE reports (
  id_laporan          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode_laporan        VARCHAR(30) NOT NULL UNIQUE DEFAULT fn_kode_laporan(),  -- nomor tiket
  id_pelapor          INT NOT NULL REFERENCES users(id_user),
  id_kategori         INT NOT NULL REFERENCES report_categories(id_kategori),
  id_fasilitas        INT REFERENCES facilities(id_fasilitas),               -- opsional, UI memakai lokasi teks bebas
  nama_barang         VARCHAR(80) NOT NULL CHECK (btrim(nama_barang) <> ''),
  lokasi_barang       VARCHAR(80) NOT NULL CHECK (btrim(lokasi_barang) <> ''),
  tanggal_kerusakan   DATE NOT NULL DEFAULT CURRENT_DATE,                    -- "Tanggal kerusakan" (tidak boleh masa depan, divalidasi di aplikasi)
  tingkat_urgensi     VARCHAR(10) NOT NULL DEFAULT 'Sedang'
    CHECK (tingkat_urgensi IN ('Rendah','Sedang','Tinggi')),
  deskripsi_kerusakan VARCHAR(300) NOT NULL DEFAULT '',                      -- opsional di form, maks. 300 karakter
  status_laporan      VARCHAR(30) NOT NULL DEFAULT 'Menunggu'
    CHECK (status_laporan IN ('Menunggu','Diproses','Selesai')),
  waktu_dibuat        TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMP NOT NULL DEFAULT NOW()
);

-- UI hanya mengunggah 1 foto per laporan (JPEG, sisi terpanjang <= 800px). Skema tetap mengizinkan lebih dari satu.
-- storage_key diisi path/URL file di storage (atau data URL bila foto disimpan langsung).
CREATE TABLE report_images (
  id_foto         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_laporan      INT NOT NULL REFERENCES reports(id_laporan) ON DELETE CASCADE,
  storage_key     TEXT NOT NULL,
  nama_file       VARCHAR(255),
  mime_type       VARCHAR(50) DEFAULT 'image/jpeg',
  ukuran_byte     BIGINT CHECK (ukuran_byte >= 0),
  status_kualitas VARCHAR(20),
  diunggah_pada   TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_analyses (
  id_analisis          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_foto              INT NOT NULL REFERENCES report_images(id_foto) ON DELETE CASCADE,
  nama_model           VARCHAR(50),
  versi_model          VARCHAR(20),
  status_proses        VARCHAR(20),
  persentase_kerusakan NUMERIC(5,2) CHECK (persentase_kerusakan BETWEEN 0 AND 100),
  hasil_json           JSONB,
  dianalisis_pada      TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_detections (
  id_deteksi         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_analisis        INT NOT NULL REFERENCES ai_analyses(id_analisis) ON DELETE CASCADE,
  id_jenis_kerusakan INT NOT NULL REFERENCES damage_categories(id_jenis_kerusakan),
  tingkat_keparahan  VARCHAR(20),
  confidence_score   NUMERIC(5,4) CHECK (confidence_score BETWEEN 0 AND 1),
  bounding_box       JSONB
);

-- Laporan bisa dihapus permanen dari UI -> semua data turunannya ikut terhapus (ON DELETE CASCADE)
CREATE TABLE report_verifications (
  id_verifikasi     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_laporan        INT NOT NULL REFERENCES reports(id_laporan) ON DELETE CASCADE,
  id_verifikator    INT REFERENCES users(id_user),          -- NULL = otomatis oleh sistem
  metode_verifikasi VARCHAR(30),
  hasil_verifikasi  VARCHAR(20),
  catatan           TEXT,
  diverifikasi_pada TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Sumber "Riwayat status" di halaman detail. Isi pertama ("Laporan dibuat") dibuat otomatis oleh trigger di bawah.
-- Perubahan status/catatan oleh admin: INSERT satu baris di sini + UPDATE reports.status_laporan dalam satu transaksi.
CREATE TABLE report_status_history (
  id_riwayat     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_laporan     INT NOT NULL REFERENCES reports(id_laporan) ON DELETE CASCADE,
  id_pengubah    INT REFERENCES users(id_user),             -- NULL = otomatis oleh sistem
  status_sebelum VARCHAR(30)
    CHECK (status_sebelum IN ('Menunggu','Diproses','Selesai')),
  status_sesudah VARCHAR(30) NOT NULL
    CHECK (status_sesudah IN ('Menunggu','Diproses','Selesai')),
  catatan        VARCHAR(200),                              -- "Catatan untuk pelapor", maks. 200 karakter
  diubah_pada    TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE repair_tasks (
  id_tugas           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_laporan         INT NOT NULL REFERENCES reports(id_laporan) ON DELETE CASCADE,
  id_petugas         INT NOT NULL REFERENCES users(id_user),
  id_pemberi_tugas   INT NOT NULL REFERENCES users(id_user),
  status_tugas       VARCHAR(20) NOT NULL DEFAULT 'Ditugaskan',
  persentase_progres SMALLINT NOT NULL DEFAULT 0 CHECK (persentase_progres BETWEEN 0 AND 100),
  tindakan           TEXT,
  ditugaskan_pada    TIMESTAMP NOT NULL DEFAULT NOW(),
  mulai_pada         TIMESTAMP,
  selesai_pada       TIMESTAMP
);

CREATE TABLE notifications (
  id_notifikasi INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_penerima   INT NOT NULL REFERENCES users(id_user),
  id_laporan    INT REFERENCES reports(id_laporan) ON DELETE CASCADE,
  judul         VARCHAR(100) NOT NULL,
  pesan         TEXT NOT NULL,
  dibuat_pada   TIMESTAMP NOT NULL DEFAULT NOW(),
  dibaca_pada   TIMESTAMP                                   -- NULL = belum dibaca
);

-- ===== Index untuk Foreign Key & kolom filter/urut =====
CREATE INDEX idx_reports_pelapor_status ON reports(id_pelapor, status_laporan);  -- "laporan saya" + filter status
CREATE INDEX idx_reports_fasilitas  ON reports(id_fasilitas);
CREATE INDEX idx_reports_kategori   ON reports(id_kategori);
CREATE INDEX idx_reports_status     ON reports(status_laporan);                   -- panel admin "Perlu ditangani"
CREATE INDEX idx_reports_dibuat     ON reports(waktu_dibuat DESC);
CREATE INDEX idx_images_laporan     ON report_images(id_laporan);
CREATE INDEX idx_analyses_foto      ON ai_analyses(id_foto);
CREATE INDEX idx_detections_analisis ON ai_detections(id_analisis);
CREATE INDEX idx_verif_laporan      ON report_verifications(id_laporan);
CREATE INDEX idx_history_laporan    ON report_status_history(id_laporan, diubah_pada);
CREATE INDEX idx_history_pengubah   ON report_status_history(id_pengubah);
CREATE INDEX idx_tasks_laporan      ON repair_tasks(id_laporan);
CREATE INDEX idx_tasks_petugas      ON repair_tasks(id_petugas);
CREATE INDEX idx_notif_penerima     ON notifications(id_penerima, dibaca_pada);

-- ===== Trigger =====

-- updated_at otomatis berubah setiap laporan diubah
CREATE FUNCTION fn_touch_updated_at() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;

CREATE TRIGGER trg_reports_touch
  BEFORE UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

-- Setiap laporan baru otomatis punya riwayat awal "Laporan dibuat" oleh pelapor (jangan di-INSERT manual lagi)
CREATE FUNCTION fn_riwayat_awal() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO report_status_history (id_laporan, id_pengubah, status_sebelum, status_sesudah, catatan, diubah_pada)
  VALUES (NEW.id_laporan, NEW.id_pelapor, NULL, NEW.status_laporan, 'Laporan dibuat', NEW.waktu_dibuat);
  RETURN NEW;
END $$;

CREATE TRIGGER trg_reports_riwayat_awal
  AFTER INSERT ON reports
  FOR EACH ROW EXECUTE FUNCTION fn_riwayat_awal();

-- ===== Data awal =====

-- Kategori pada dropdown "Kategori" (urutan sama dengan di index.html)
INSERT INTO report_categories (nama_kategori, ikon, urutan) VALUES
  ('Listrik','💡',1),
  ('AC & pendingin','❄️',2),
  ('Furnitur','🪑',3),
  ('Komputer & elektronik','💻',4),
  ('Air & sanitasi','🚰',5),
  ('Bangunan','🧱',6),
  ('Lainnya','🔧',7);

INSERT INTO damage_categories (nama_jenis, deskripsi) VALUES
  ('Retak','Keretakan pada dinding, lantai, atau perabot'),
  ('Pecah','Kaca, keramik, atau komponen pecah'),
  ('Kebocoran','Kebocoran pipa, atap, atau AC'),
  ('Kelistrikan','Gangguan lampu, stop kontak, atau instalasi listrik');

-- Akun demo admin (admin / admin123), hash = SHA-256('fastrep|admin123') sama dengan fungsi H() di index.html.
-- Untuk produksi: ganti password & pakai bcrypt/argon2 di sisi server.
INSERT INTO users (nama_pengguna, nama_lengkap, password_hash, role) VALUES
  ('admin','Administrator','50f17f4964dc0e0de7babdb9cadc4838d20d2e1858187ef2234eae67e6688759','admin');
