# Spec — Perbaikan bug CRUD model (add / edit / read / delete)

- Tanggal: 2027-01-01
- Status: **SELESAI.** F1–F9 diimplementasi + deploy 2027-01-01 (`npm run check` 0 error/0 warning;
  `version.json` live = `1798820094379` cocok). Regresi e2e T1–T8 **semua PASS** (live dashboard
  + proxy, subagent, 0 console error app; hasil di bawah). O1/O2 ✅ selesai.
- Target: `/opt/litellm/frontend-svelte` (dashboard) + tindakan operasional pada proxy `https://lane.gourl.my.id` (LiteLLM v1.115.1, `STORE_MODEL_IN_DB=True`)
- Bukti: insiden produksi user (model `cbpay/deepseek-v4.1-flash-value`) + e2e smoke test browser 2027-01-01 di `https://aillm.gourl.my.id` (Playwright headless, data CoralPremium asli: upstream `coralbricks/deepseek-v4.1-flash-value`, credential `CoralPremium`)

## 1. Tujuan

Memperbaiki seluruh bug yang ditemukan pada alur tambah/edit/baca/hapus model di dashboard,
sehingga:

1. gagal tambah/edit tidak meninggalkan baris DB yatim yang tak terlihat dan tak terhapus dari UI;
2. user tidak bisa membuat baris duplikat tanpa sadar;
3. kegagalan apply ke router tidak pernah dilaporkan sebagai sukses;
4. list selalu mencerminkan state proxy sebenarnya, tanpa baris basi atau baris tersembunyi.

## 2. Temuan

| ID | Flow | Ringkasan | Severity | Status |
| --- | --- | --- | --- | --- |
| B1 | add | Gagal register router → baris DB yatim: 500 tapi row tersimpan, tak pernah tampil di list, spam WARNING tiap ~30 dtk | kritikal | terkonfirmasi (insiden user + audit kode) |
| B2 | add | Tidak ada cek duplikat/idempotensi saat submit → baris duplikat tanpa batas | tinggi | terkonfirmasi live |
| B3 | edit | Edit jadi invalid → **200 "sukses"**; DB berisi nilai invalid, router melayani nilai lama; restart pod = model hilang | kritikal | terkonfirmasi live |
| B4 | delete | Baris terhapus masih tampil di list sampai refresh manual (race dengan eviction router async) | rendah | terkonfirmasi live |
| B5 | read | Baris DB-only (belum pernah live di router) tidak pernah tampil di `/v2/model/info` → tidak ada jalur perbaikan/penghapusan dari UI | tinggi | terkonfirmasi (konsekuensi B1/B3) |
| P1 | read | `fetchModelDeployments` hardcode `page=1&size=200` → truncation diam-diam di atas 200 model | rendah (potensi) | audit kode |
| P2 | edit | `editModelByName` mengedit deployment **pertama** di grup tanpa disambiguasi (grup `adp/deepseek-v4.1-flash-1017` punya 3 deployment) | sedang (potensi) | audit kode |
| P3 | edit | `api_key` di-redaksi dari `/v2/model/info` → `hadApiKey` selalu false → alur "hapus API key" dead code | sedang (potensi, perlu verifikasi) | audit kode |
| P4 | add/edit | Tidak ada validasi/permintaan konfirmasi upstream tanpa prefix provider (kontributor B1/B3) | sedang (potensi) | audit kode |
| P5 | edit | Fallback `updateModel` (404/405 → `POST /model/update`) memberi pesan membingungkan bila model benar-benar sudah terhapus | rendah (potensi) | audit kode |

## 3. Insiden dan bukti reproduksi

### 3.1 Insiden user (produksi, 2027-01-01 21:44–21:48 WIB clock proxy)

1. User menambah model `cbpay/deepseek-v4.1-flash-value` lewat dashboard dengan upstream
   `deepseek-v4.1-flash-value` (**tanpa prefix provider**) + credential.
2. `POST /model/new` → `500 Internal Server Error`, dua kali (user submit dua kali).
   Baris DB terbentuk: `7e779e88-1536-4679-833e-58d3c9ba1204` dan `017aaf5c-f26f-446e-917a-1ba869d3a235`.
3. Log proxy berulang tiap ~30 detik:
   `registry.py:1780 - Error upserting deployment cbpay/deepseek-v4.1-flash-value (id=…): litellm.BadRequestError: LLM Provider NOT provided. … You passed model=deepseek-v4.1-flash-value`
4. `/v2/model/info` tidak mengembalikan kedua baris → model tidak tampil di list dashboard,
   dan karena tak terlihat, tidak bisa diedit/dihapus lewat UI.

### 3.2 E2e smoke test (2027-01-01, data `tmp-*`, dibersihkan setelahnya)

Lingkungan: dashboard live + proxy live, Playwright headless, koneksi di-seed tanpa mengekspos
master key. Data CoralPremium asli: upstream `coralbricks/deepseek-v4.1-flash-value`,
credential `CoralPremium`, harga `$0.30/$1.20` per 1M token, context `1048576/393216`
(mencerminkan deployment `cb/deepseek-v4.1-flash-value` yang sudah jalan).

| # | Langkah | Hasil |
| --- | --- | --- |
| 1 | Add valid (`tmp-smoke-cbpay-e2e`, id `e8f79c1d-…`) | ✅ sukses; tampil di list UI, `/v2/model/info`, dan DB |
| 2 | Add duplikat persis (nama + upstream + credential sama) | ❌ **B2**: sukses tanpa peringatan; baris kedua `8969588d-…` terbentuk |
| 3 | Edit rename grup (`e8f79c1d` → `tmp-smoke-edit-ok`) | ✅ sukses; rename persisten di DB |
| 4 | Edit invalid (upstream `deepseek-v4.1-flash-value`, tanpa prefix) pada `8969588d` | ❌ **B3**: respons **200**, toast "updated", dialog tertutup; UI tetap menampilkan upstream lama sebagai `active`; DB menyimpan nilai invalid; log `Error upserting deployment tmp-smoke-cbpay-e2e (id=8969588d…)` tiap ~30 dtk |
| 5 | Delete `8969588d` lewat UI | ✅ DB + API bersih; ❌ **B4**: baris masih tampil di list sampai refresh manual |
| 6 | Delete `e8f79c1d` lewat UI | ✅ sama: race B4, bersih setelah refresh manual |
| 7 | Console browser sepanjang sesi | ✅ 0 error |
| 8 | Cleanup | ✅ 0 baris `tmp-%` di DB; 30 baris total (28 live + 2 yatim insiden) |

## 4. Akar masalah (upstream LiteLLM v1.115.1)

Rantai kode, semua di checkout `/opt/litellm/litellm-upstream`:

- **Add** — `litellm/proxy/management_endpoints/model_management_endpoints.py:3567` `add_new_model`:
  1. `add_model_to_db` meng-commit baris DB (durabel, **tanpa** transaksi bersama registrasi router);
  2. `proxy_config.add_deployment` → `litellm/router_rust/surface/registry.py:1746` `_core_upsert_deployment`:
     exception ditangkap karena `ignore_invalid_deployments=True` → hanya WARNING
     (`registry.py:1780`), deployment **tidak** diinstal ("Keeping its previous deployment, if any");
  3. sumber error: `litellm/litellm_core_utils/get_llm_provider_logic.py:611` —
     `deepseek-v4.1-flash-value` tanpa prefix tidak bisa dipetakan ke provider mana pun;
  4. `raise_if_reload_degraded_serving` (`model_management_endpoints.py:4447`) mendeteksi id yang
     ditulis tidak live → `ProxyException` 500 dengan pesan *"Model create was saved to the
     database, but the model id(s) [\<id\>] are not live in this pod's router…"*.
     **Baris DB tidak di-rollback** → B1. Pesan yang memulai dengan "saved to the database"
     mudah disalahartikan sebagai sukses.
- **Edit** — `patch_model` (`model_management_endpoints.py:2048`):
  1. baris DB di-update lebih dulu dengan nilai invalid;
  2. `clear_cache()` → upsert gagal → deployment **lama tetap live** di router;
  3. `raise_if_reload_degraded_serving` memeriksa apakah id hasil tulis masih live — **masih**
     (deployment lama) → lolos → respons **200**. DB (invalid) dan router (lama) berbeda → B3.
  4. Karena row DB invalid, loop reconcile (~30 dtk) terus gagal upsert → WARNING permanen.
- **Read** — `/v2/model/info` (`litellm/proxy/proxy_server.py:18767`) membangun daftar dari
  `llm_router.registry().all()` (state router in-memory), **bukan** dari tabel DB mentah →
  baris DB-only tidak pernah terlihat → B5. Docstring endpoint memang menyatakan
  "Returns configured **router** deployments".
- **Delete** — `delete_model` (`model_management_endpoints.py:3387`): hapus baris DB lalu
  `llm_router.apply(ChangeSet(delete=[id]))` di bawah `DB_RECONCILE_LOCK`. Eviction ke registry
  ternyata **eventually-consistent setelah respons kembali** (terbukti di langkah 5/6): refetch
  frontend yang langsung ikut respons bisa masih melihat deployment di router → baris "bangkit"
  lagi di UI sampai refresh berikutnya → B4.
- **Duplikat** — tidak ada cek duplikat di `/model/new` (maaf, ini memang fiturnya: satu
  `model_name` grup boleh punya banyak deployment untuk load-balancing) dan tidak ada guard di
  dashboard → B2 adalah murni tanggung jawab frontend.

## 5. Desain perbaikan

### 5.1 Frontend (kode kita — scope implementasi utama)

- **F1 — Cek duplikat sebelum submit (B2).**
  Saat submit mode create: `fetchModelDeployments` segar, lalu bandingkan.
  - `model_name` **dan** `upstream` identik dengan deployment yang sudah ada → **blokir** dengan
    error inline: "Deployment identik sudah ada (id `…`). Ubah upstream/nama atau batalkan."
  - `model_name` sama dengan upstream berbeda → izinkan (load-balancing sah) tapi tampilkan
    catatan info di modal: "Grup ini sudah punya N deployment; yang baru akan ditambahkan ke grup."
  File: `src/components/ModelFormModal.svelte` (submit), helper di `src/lib/litellm.ts`.

- **F2 — Deteksi + pembersihan baris yatim saat create gagal (B1/B5).**
  Tangkap respons create yang gagal dengan pesan cocok `/saved to the database/`:
  - ekstrak id deployment dari pesan (id ada di message: `the model id(s) ['…'] are not live`);
  - tampilkan panel error khusus (bukan error generik): "Deployment tersimpan di database tetapi
    **tidak terdaftar di router** (penyebab umum: upstream tanpa prefix provider). Baris yatim:
    `id…`" + tombol **"Hapus baris yatim"** → `POST /model/delete` per id → refresh list;
  - jika id gagal diekstrak → tampilkan pesan mentah + petunjuk cek log proxy.
  File: `src/components/ModelFormModal.svelte`, `src/lib/litellm.ts`.

- **F3 — Verifikasi setelah update (B3).**
  Setelah `updateModel` respons 200: refetch deployments, bandingkan `upstream`/`model_name`/
  parameter yang dikirim dengan hasil baca. Bila berbeda → toast error: "Update tersimpan di DB
  tetapi **belum diterapkan router** (list masih menampilkan nilai lama). Perbaiki nilai upstream
  lalu simpan ulang." dan biarkan modal terbuka dengan peringatan.
  File: `src/components/Models.svelte` (`saveModel`), `src/lib/app.svelte.ts`.

- **F4 — Retry refetch setelah delete (B4).**
  Setelah `deleteModel` sukses + optimistic local remove: refetch dengan retry (maks 3×, jeda
  1,5 dtk) sampai id hilang dari hasil; fallback terakhir `reload()` penuh.
  File: `src/components/Models.svelte` (`removeModel`), `src/lib/app.svelte.ts`.

- **F5 — Peringatan upstream tanpa prefix (P4, kontributor B1/B3).**
  Warning amber non-blocking di bawah field Upstream saat nilai tidak mengandung `/`:
  "Tanpa prefix provider (mis. `coralbricks/`, `openai/`, `nvidia_nim/`) deployment bisa gagal
  terdaftar di router — contoh valid: `coralbricks/deepseek-v4.1-flash-value`."
  Non-blocking karena nama tanpa prefix sah untuk provider default (mis. `gpt-4o`).
  File: `src/components/ModelFormModal.svelte`.

- **F6 — Disambiguasi edit grup multi-deployment (P2).**
  `editModelByName`: jika grup punya ≥2 deployment, buka chooser kecil (daftar id + upstream)
  sebelum membuka form, bukan mengedit deployment pertama secara diam-diam.
  File: `src/components/Models.svelte`.

- **F7 — Paginasi penuh daftar deployment (P1).**
  `fetchModelDeployments`: loop halaman sampai habis (hormati `total_pages` dari respons;
  `size=200` per halaman), atau minimal `size=500` + notifikasi bila terpotong.
  File: `src/lib/litellm.ts`.

- **F8 — Verifikasi lalu perbaiki alur api_key (P3).** ✅ diverifikasi live 2027-01-01:
  `/v2/model/info` **menghilangkan `api_key` sepenuhnya** (bahkan dengan `use_stored_params=true`;
  diuji dengan model probe `tmp-f8-probe` yang sudah dihapus) → `hadApiKey` selalu false →
  checkbox dead code terkonfirmasi. Respons create/update mengembalikan key `api_key` dengan
  nilai terenkripsi at-rest (presence terdeteksi, nilai tidak). PATCH dengan
  `litellm_params_to_remove: ["api_key"]` → **200 baik saat key ada maupun tidak** (no-op aman).
  Implementasi: checkbox "Hapus API key tersimpan (jika ada)" selalu tampil di edit mode
  (tidak bergantung pada `hadApiKey`), mengirim `litellm_params_to_remove: ["api_key"]`;
  tooltip menjelaskan proxy menyembunyikan key sehingga presence tak terverifikasi UI.
  File: `src/components/ModelFormModal.svelte`, `src/lib/litellm.ts`.

- **F9 — Input harga cache read & cache write di form (fitur — permintaan user 2027-01-01).**
  Saat ini harga cache hanya bisa diisi lewat editor generik `model_info` (tab model_info →
  grup Limits; entri `MODEL_INFO_DEFS` `cache_read_input_token_cost`/`cache_creation_input_token_cost`,
  `modelParams.ts:337-338`) — tidak berdiri sejajar dengan Input/Output price di tab Basics.
  Perubahan:
  - Tambah dua field `ParamValueInput kind="pricePerMillion"` di grid harga tab Basics,
    tepat setelah Input/Output price (`ModelFormModal.svelte:444-463`):
    - "Cache read price ($ / 1M tokens)" → key `cache_read_input_token_cost`;
    - "Cache write price ($ / 1M tokens)" → key `cache_creation_input_token_cost`.
  - Pakai helper yang sudah ada: `priceValue()`/`setPrice()`/`reportBasicValidity()`.
    Kedua key sudah termasuk `MIRRORED_PRICING_KEYS` (`modelParams.ts:41-48`) sehingga
    mirroring client-side ke `model_info` otomatis; upstream juga me-mirror
    `litellm_params` → `model_info` untuk key-key ini (`MirroredPricingParams`,
    `litellm/types/utils.py:4290-4315`; `Deployment.__init__` menyalinnya via
    `SPECIAL_MODEL_INFO_PARAMS`, `litellm/types/router.py:950,975`), dan cost calculator
    membacanya dari `model_info` (`litellm/utils.py:8172-8195`) — jadi menulis ke kedua
    blob dari form konsisten dengan perilaku input/output.
  - Tambah kedua key ke `MODEL_PARAM_EXCLUDE` dan `MODEL_INFO_EXCLUDE`, dan hapus dua
    entri dari `MODEL_INFO_DEFS` — pola sama dengan `input_cost_per_token`/
    `output_cost_per_token` yang sudah di-exclude agar tidak muncul dobel di editor JSON.
  - Clear field → `setPrice(key, undefined)` menghapus dari params + set `model_info` ke
    `null`; proxy menerima null untuk key ini (`NULL_CLEARABLE_LITELLM_PARAMS`,
    `model_management_endpoints.py:244`) — alur clear sudah terbukti untuk input/output,
    tidak ada edge case baru.
  - Tooltip tiap field: "Ditulis ke litellm_params.<key> (USD per token) dan dicerminkan
    ke model_info. Kosongkan untuk menghapus override harga."
  - Opsional (di luar scope awal): tampilkan harga cache di list/detail model
    (`litellm.ts:133-141` saat ini hanya memetakan input/output price).
  - Di luar scope: `explicit_cache_read_input_token_cost` (pricing cache eksplisit gaya
    Anthropic) — tetap bisa diakses lewat editor custom bila dibutuhkan.
  File: `src/components/ModelFormModal.svelte`, `src/lib/modelParams.ts`.

### 5.2 Operasional (data proxy — butuh approval user)

- **O1 — Hapus 2 baris yatim insiden** ✅ selesai 2027-01-01 (kedua delete HTTP 200; DB 30 → 28 baris; spam `Error upserting` berhenti — 0 kejadian dalam 70 dtk setelahnya):
  `POST /model/delete` dengan `{"id":"7e779e88-1536-4679-833e-58d3c9ba1204"}` dan
  `{"id":"017aaf5c-f26f-446e-917a-1ba869d3a235"}` memakai admin key.
  (Kedua baris tidak pernah diserve; aman dihapus.)
- **O2 — Buat ulang model cbpay dengan benar** ✅ selesai 2027-01-01 (id baru `fc66bb0c-91ea-470a-95eb-c6cb515ab4ae`; tampil di `/v2/model/info` dengan upstream `coralbricks/deepseek-v4.1-flash-value` + credential `CoralPremium`; chat completion uji lulus — `content: "ok"`, `finish_reason: stop`):
  `model_name: cbpay/deepseek-v4.1-flash-value`, upstream `coralbricks/deepseek-v4.1-flash-value`,
  credential `CoralPremium`, mode `chat`, harga `0.30/1.20` per 1M, context `1048576/393216` —
  lewat dashboard atau `POST /model/new`; verifikasi tampil di list + satu chat completion uji.

### 5.3 Upstream (dicatat, tidak diimplementasi — image vendored v1.115.1)

- U1 — `/model/new` sebaiknya me-rollback/menandai baris DB bila registrasi router gagal.
- U2 — `PATCH /model/{id}/update` sebaiknya mengembalikan 4xx bila nilai baru tidak bisa
  diserve, bukan 200 dengan nilai lama (saat ini B3 lolos karena deployment lama masih live).
- U3 — `/v2/model/info` sebaiknya punya opsi menampilkan baris DB yang belum/tidak live
  (mis. `include_unserved=true`) agar alatmgadmin bisa membersihkan yatim tanpa SQL.
- **Draf issue siap filing (2027-01-01):** `docs/upstream-issues/U1-model-new-orphan-rows.md`,
  `docs/upstream-issues/U2-patch-update-false-200.md`, `docs/upstream-issues/U3-v2-model-info-db-only.md`
  — lengkap dengan reproduction, bukti produksi, dan code path v1.115.1. U2 terkonfirmasi live
  selama e2e T4. F2/F3/F7 adalah mitigasi dashboard sampai upstream memperbaiki.

## 6. Rencana implementasi

Urutan pekerjaan (semua frontend kecuali 5–6):

1. `src/lib/litellm.ts`: helper paginasi (F7) + util deteksi pesan "saved to the database" dan
   ekstraksi id (F2) + retry-refetch helper (F4).
2. `src/components/ModelFormModal.svelte` + `src/lib/modelParams.ts`: F1 cek duplikat, F2 panel
   yatim, F5 warning prefix, F8 indikator/hapus api_key, F9 input harga cache read/write
   (field Basics + exclude list + hapus entri duplikat dari `MODEL_INFO_DEFS`).
3. `src/components/Models.svelte` + `src/lib/app.svelte.ts`: F3 verifikasi pasca-update,
   F4 delete-retry, F6 chooser multi-deployment.
4. `npm run check` (0 error/0 warning) → `npm run build` → `npm run deploy` → cocokkan
   `version.json` live.
5. O1 (hapus yatim) + O2 (buat ulang model cbpay) setelah approval.
6. Regresi e2e (bab 7).

## 7. Rencana test

E2e live (Playwright, data `tmp-*`, cleanup di akhir), plus regresi happy path:

- T1 — add valid → tampil di list (regresi happy path).
- T2 — add duplikat persis → diblokir UI dengan error (F1).
- T3 — add upstream tanpa prefix → 500 → panel yatim dengan id → "Hapus baris yatim" →
  baris hilang dari DB (F2). Sertakan bukti message 500 ter-extract id-nya.
- T4 — edit upstream invalid → toast error + modal terbuka + list tetap nilai lama (F3).
- T5 — delete → baris hilang dari list **tanpa** refresh manual (F4).
- T6 — klik edit pada grup `adp/deepseek-v4.1-flash-1017` (3 deployment) → chooser muncul (F6).
- T7 — daftar deployment > 1 halaman (uji dengan menurunkan `size` di helper test / mock) →
  semua halaman termuat (F7).
- T8 — add model dengan cache read/write price terisi (mis. read `0.15`, write `0.375` per 1M) →
  preview payload memuat `cache_read_input_token_cost`/`cache_creation_input_token_cost` di
  `litellm_params` **dan** `model_info`; setelah simpan, `/v2/model/info` mengembalikan kedua
  key; edit deployment itu → field ter-pre-fill benar; kosongkan keduanya → tersimpan sebagai
  penghapusan (params removal + `model_info` null); editor model_info/params tidak lagi
  menampilkan baris duplikat untuk kedua key (F9).
- Semua langkah: 0 console error; 0 baris `tmp-%` tersisa di DB; tidak ada kredensial di
  screenshot/log.

### 7.1 Hasil eksekusi (2027-01-01, live, subagent — semua PASS)

| Test | Hasil | Bukti ringkas |
| --- | --- | --- |
| T1 add valid | ✅ | Toast "added"; row id `7395a89d-…` tampil di list |
| T2 duplikat diblokir | ✅ | Error inline "Deployment identik sudah ada (id …)"; API tetap 1 row |
| T2b banner F1 (ekstra) | ✅ | Nama sama + upstream beda → banner amber "Grup ini sudah punya 1 deployment" + tombol konfirmasi; deployment ke-2 bertambah, lalu dibersihkan |
| T3 yatim + cleanup | ✅ | 500 → panel yatim dengan id `806bbd1a-…` (cocok dengan pesan); "Hapus baris yatim" → sukses; DB `tmp-%` = 0 |
| T4 edit invalid | ✅ | Error "Update tersimpan di DB tetapi belum diterapkan router — upstream: dikirim …, router masih melayani …"; modal terbuka; list nilai lama |
| T5 delete tanpa refresh | ✅ | Row hilang tanpa reload manual; retry F4 menyerap race eviction; API 0 row |
| T6 chooser grup | ✅ | Grup `adp/deepseek-v4.1-flash-1017` → chooser 3 deployment; batal tanpa edit |
| T7 paginasi | ✅ (deviasi) | Mock server loopback diblokir Chrome PNA → dipakai Playwright route interception: tepat 2 request (page=1,2) honoring `total_pages: 2`, 4 row mock ter-render; koneksi real dipulihkan (29 of 29) |
| T8 harga cache | ✅ | Preview: `cache_read_input_token_cost: 1.5e-7` + `cache_creation_input_token_cost: 3.75e-7` di `litellm_params` DAN `model_info`; persisten via API; pre-fill `0.15`/`0.375` saat edit; clear → penghapusan |
| F5 warning prefix | ✅ | Amber warning muncul saat upstream tanpa `/` |
| F8 checkbox api_key | ✅ | Selalu tampil di edit mode; tidak dicentang saat uji |
| Console | ✅ | 0 error app; 1 network log 500 = uji T3 yang disengaja; 6 error lain = percobaan seeding harness (di luar app) |

Catatan: (1) konversi $0.375/1M = `3.75e-7` per token (angka `3.7e-7` di brief uji adalah typo —
aplikasi benar); (2) U2 terkonfirmasi live: PATCH edit invalid tetap 200 + DB menyimpan nilai
invalid sementara router melayani nilai lama — F3 menangkap persis skenario ini; (3) verifikasi
state akhir independen setelah test: DB 29 baris, 0 `tmp-%`, `cbpay/deepseek-v4.1-flash-value`
(id `fc66bb0c-…`) utuh; environment test (key server port 7788 + file key) sudah dimatikan/dihapus.

## 8. Di luar scope

- CRUD auto-router (`/models/auto-routers`, `AutoRouterModal.svelte`) — pola bug serupa mungkin
  berlaku; audit terpisah.
- Patch image LiteLLM upstream (U1–U3 hanya dicatat / dilaporkan).
- Bulk add/edit/delete model.