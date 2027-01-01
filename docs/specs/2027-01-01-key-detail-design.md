# Spec — Detail Key 1:1 LiteLLM UI untuk Dashboard Svelte

- Tanggal: 2027-01-01
- Status: final, menunggu approval sebelum rencana implementasi
- Acuan perilaku: LiteLLM Admin UI v1.115.1, sumber resmi di
  `litellm-upstream/litellm/ui/litellm-dashboard`
  (`app/(dashboard)/api-keys/`, `components/VirtualKeysPage/`,
  `components/templates/key_info_view.tsx`, `key_edit_view.tsx`,
  `components/templates/key_detail/*`)
- Target: `/opt/litellm/frontend-svelte`

## 1. Tujuan

Memberi dashboard Svelte perilaku yang sama dengan Admin UI resmi LiteLLM: klik satu baris di daftar
virtual keys membuka halaman detail key (bukan modal), halaman itu menampilkan data dan statistik key,
dan key bisa diedit dari tab Settings.

## 2. Ruang lingkup

Termasuk:

- Row key bisa diklik, membuka detail penuh layar dengan URL deep link.
- Header detail: identitas key, status, owner/team/org/project, secret key dan key ID (mask + copy),
  aksi regenerate, block/unblock, reset spend, delete.
- Tab Overview: kartu Spend, Lifecycle, Rate limits, Access, Guardrails/Logging (jika ada),
  Other settings, dan ringkasan bagian yang belum di-set.
- Tab Activity: aktivitas harian per key (spend, request, token, success/fail, model teratas) dengan
  pemilihan rentang tanggal.
- Tab Settings: tampilan read-only fakta key, tombol Edit, form edit, simpan via `POST /key/update`,
  hanya mengirim field yang berubah.
- Loading skeleton, error state, toast, konfirmasi untuk aksi destruktif.

Tidak termasuk (dicatat sebagai fase berikutnya):

- Tab Lens, tab Savings, tab Auto-router usage.
- Bulk selection, bulk edit, bulk delete.
- Create key (sudah ada di `CreateKeyModal.svelte`).
- Field enterprise yang tidak aktif di deployment ini (lihat 8.6).

## 3. Pendekatan

Tiga cara membuka detail:

- A. Parameter query pada halaman `/keys` (`?key=<token>&tab=<tab>`), detail menggantikan list di
  halaman yang sama. Ini yang dipakai Admin UI resmi (`useQueryState("key")` + `useUrlTab`).
  Deep link jalan tanpa route baru, cocok untuk adapter-static, dan state back/forward konsisten.
- B. Route dinamis `/keys/[token]`. Deep link lebih bersih, tetapi `adapter-static` butuh prerender
  entry atau fallback SPA, dan menambah entri navigasi di `nav.ts`.
- C. Drawer di kanan (komponen `Drawer.svelte`). Paling murah, tetapi tidak 1:1 dengan UI resmi,
  ruang sempit untuk 5 kartu statistik dan form panjang, dan tab Activity butuh lebar penuh.

Pilihan: A. Alasan: 1:1 dengan UI resmi, tidak mengubah struktur routing/statis, dan parameter `tab`
bisa dipakai untuk deep link ke tab tertentu. B dan C ditolak karena alasan di atas, bukan karena
tidak bisa.

## 4. Alur pengguna

1. Di tabel `/keys`, klik baris (atau Enter/Space saat baris fokus). Baris punya affordance hover dan
   `aria-label` "Buka key <alias>". Baris tidak lagi punya tombol aksi (edit, block, regenerate, reset
   spend, revoke); semua aksi pindah ke header detail seperti UI resmi.
2. URL menjadi `/keys?key=<token>&tab=overview` (push history). List tidak dirender lagi; yang tampil
   skeleton lalu detail.
3. Detail memuat data: cari key di `app.data.keys` (sudah ada dari `/key/list`). Jika tidak ada
   (mis. deep link ke key yang bukan di halaman list saat ini), panggil `GET /key/info?key=<token>`.
4. Pindah tab mengubah `tab` dengan replace history. Tombol back kembali ke list (`?key` dihapus).
5. Aksi:
   - Edit → tab Settings masuk mode edit → Save → `POST /key/update` → merge respons ke state lokal,
     refetch list, toast sukses, keluar mode edit.
   - Regenerate → modal konfirmasi (opsional ubah alias dan durasi) → `POST /key/{token}/regenerate`
     → tampilkan secret baru sekali → token key berubah, `?key=` diganti token baru (replace), list
     di-refetch.
   - Block/Unblock → modal konfirmasi → `POST /key/block` atau `/key/unblock` → update status lokal.
   - Reset spend → modal konfirmasi → `POST /key/{token}/reset_spend` dengan `reset_to: 0` → refetch.
   - Delete → modal konfirmasi → `POST /key/delete` body `{keys:[token]}` → kembali ke list, refetch.

## 5. URL state dan navigasi

- `?key=<token_id atau token>` menentukan mode detail. Nilai diambil dari `key.token_id || key.token`.
- `?tab=overview|activity|settings` default `overview`. Nilai tidak valid fallback ke `overview`.
- Buka key: `goto('/keys?key=...&tab=overview')` (push). Pindah tab: `replaceState`.
- Back/ESC: hapus `key`/`tab`, kembali ke list. Tombol "Back to keys" di header.
- Filter list (search, status, environment) ikut disimpan di URL (`q`, `status`, `env`) supaya
  kembali dari detail tidak menghapus filter.
- Regenerate yang menghasilkan token baru: `replaceState` ke token baru supaya refresh tidak 404.
- Saat detail terbuka, scroll list tidak dipertahankan; simpan posisi terakhir di state agar back
  mengembalikan posisi scroll (nice to have, tidak wajib di fase 1).

## 6. Data dan endpoint

### 6.1 List (sudah ada, perlu disesuaikan)

`GET /key/list` — UI resmi memakai server-side pagination/sort/filter.

| Param | Nilai |
| --- | --- |
| `page`, `size` | `size` maksimal 100; default UI 50 |
| `sort_by`, `sort_order` | `created_at`, `spend`, `total_spend`, `max_budget`, `last_active`, `expires`, `budget_reset_at`, `updated_at`, `key_alias`; `asc`/`desc` |
| `status` | `active`, `expired`, `revoked`, `deleted` |
| `key_alias`, `key_hash`, `team_id`, `organization_id`, `user_id` | filter |
| `search` | substring alias/user (dipakai UI resmi) |
| `expand=user` | menyertakan objek `user` |
| `return_full_object=true` | objek key lengkap |
| `include_team_keys=true`, `include_created_by_keys=true` | scope admin |
| `substring_matching=true` | admin saja |

Respons: `{keys: KeyRecord[], current_page, total_count, total_pages}`.

Catatan implementasi Svelte: `loadCoreData` sekarang menarik 100 key sekali dan `normalizeKey`
membuang hampir semua field. Detail butuh objek lengkap, jadi simpan objek mentah (lihat 9.1).

### 6.2 Detail key

- `GET /key/info?key=<token>` → `{key, info}`. `info` berisi objek key lengkap (field sama dengan
  `/key/list`). Dipakai saat key tidak ada di state list.
- `GET /v2/user/info?user_id=<id>` → owner (`user_id`, `user_email`, `user_alias`, `max_budget`,
  `budget_duration`, `spend`) untuk hover owner dan budget warisan.
- `GET /team/info?team_id=<id>&include_members=false&key_limit=1` → `team_info` (nama, max_budget,
  budget_duration) untuk budget warisan dan link tim.
- Budget warisan dihitung klien, bukan endpoint khusus: key (own `max_budget`), team, team member,
  organization, user. Sumber data tim/org/user sudah ada di `app.data`.

### 6.3 Activity

`GET /user/daily/activity/aggregated` dengan query:

| Param | Nilai |
| --- | --- |
| `start_date`, `end_date` | `YYYY-MM-DD` |
| `api_key` | token key (bukan hash) |
| `user_id` | diisi hanya untuk non-admin (`spendScopeUserId`) |
| `timezone` | offset menit browser (`new Date().getTimezoneOffset()`) |
| `page` | pagination untuk endpoint yang sama di UI resmi |

Respons menyediakan `results` harian dan `metadata` total (spend, api_requests, successful/failed,
prompt/completion/total tokens, cache read/creation, response time) plus breakdown per model.

### 6.4 Aksi

| Method | Endpoint | Body | Efek |
| --- | --- | --- | --- |
| POST | `/key/update` | `{key: <token_id>, ...field berubah}` | merge patch, field yang tidak dikirim tidak berubah |
| POST | `/key/{token}/regenerate` | `{key_alias?, duration?}` | token baru; respons `{key, token_id}`; secret hanya tampil sekali |
| POST | `/key/block` | `{key: <token>}` | `blocked=true` |
| POST | `/key/unblock` | `{key: <token>}` | `blocked=false` |
| POST | `/key/{token}/reset_spend` | `{reset_to: 0}` | spend kembali 0 |
| POST | `/key/delete` | `{keys: [token]}` | key dihapus |

Catatan penting: UI resmi mengirim `token` di body `/key/update`, padahal backend memakai `key` dan
fallback ke `key_alias`. Spec ini mengirim `key: <token_id>` secara eksplisit supaya key tanpa alias
tetap bisa diedit. Ini deviasi teknis yang disengaja, perilaku UI tetap sama.

`/key/update` adalah merge patch: `null` menghapus nilai kolom, field metadata (tags, guardrails,
prompts, allowed_passthrough_routes, `max_budget_alert_emails`) di-merge, dan `metadata` menggantikan
seluruh objek metadata. Karena itu payload edit harus dibangun eksplisit, bukan menyebar seluruh objek.

## 7. Layout detail

### 7.1 Header

- Baris atas: tombol back "Back to keys".
- Judul: ikon key, `key_alias` (fallback `key_name`), tombol copy alias, badge status.
- Metadata sebaris dengan ikon: owner (alias/email/user id, hover menampilkan ketiganya + copy),
  team (link), organization, project, chip `key_name` (tampilan singkat, tanpa copy) dan key ID chip
  (`token_id`, middle-truncate + copy).
  Secret asli tidak bisa diambil ulang; `key_name` bukan secret, jadi jangan beri tombol copy atau
  label "secret key" yang bisa disalahartikan.
- Aksi kanan: tombol `Regenerate key` dan menu `…` (Unblock/Block, Reset spend, Delete). Aksi
  destruktif diberi warna bahaya dan konfirmasi.
- Status: `blocked` jika `blocked`; `overBudget` jika spend ≥ budget efektif; `expired` jika `expires`
  sudah lewat; selain itu `active`.

### 7.2 Tab Overview

Urutan kartu mengikuti UI resmi:

1. Alert: key diblokir (dengan tombol Unblock), budget habis (nama scope, spend/limit, reset, link).
2. Spend card:
   - Spend periode ini (`spend`) + hint periode/reset (`budget_duration`, `budget_reset_at`).
   - Lifetime spend (`total_spend`), dengan hint "backfill" bila `total_spend < spend`, dan "since
     <created_at>".
   - Can still spend: sisa budget, meter, badge throttled/blocking, teks spend vs limit.
   - Applied budgets: daftar budget yang berlaku (Key/Team/Team member/Organization/User) dengan meter,
     persentase, dan link ke halaman budget terkait.
   - Footer: alert threshold email (`metadata.max_budget_alert_emails`) dan budget fallbacks
     (`budget_fallbacks`).
   - Tombol "Open activity" pindah ke tab Activity.
3. Lifecycle card (timeline): created (+ created by), last rotated, last updated, last used, expires,
   next rotation, auto rotation off. Aturan status titik: `never`, `moot` (rotasi setelah expired),
   `off`, `warn` bila expired/≤7 hari.
4. Rate limits card (hanya jika ada limit): RPM, TPM, TPD, max parallel; tabel per model
   (`metadata.model_rpm_limit`, `metadata.model_tpm_limit`) dan per tag (`metadata.tag_rpm_limit`).
5. Access card: daftar model; kalau `models` kosong atau berisi sentinel, tampilkan "All team models"
   atau "All proxy models". Lalu MCP servers (none/blocked/all proxy/list), vector stores, agents,
   search tools, skills dari `object_permission`.
6. Guardrails + Logging card (hanya jika ada): `metadata.guardrails`, `metadata.policies` (+ guardrail
   hasil resolve policy), integrasi logging (`metadata` callback settings), disabled callbacks.
7. Other settings: tags, allowed routes, pass-through routes, prompts, prompt caching, estimated
   output tokens (default dan per model), jumlah field router settings + lihat JSON, metadata JSON.
8. Strip "Belum di-set": daftar bagian kosong (rate limits, MCP, vector stores, agents, skills,
   guardrails, policies, logging).

Kartu hanya dirender bila datanya ada, kecuali Spend/Lifecycle/Access/Other yang selalu tampil.

### 7.3 Tab Activity

- Pemilih rentang tanggal (reuse `RangeSelect` + preset 24 jam/7 hari/30 hari, default 7 hari).
- Ringkasan: total spend, request, success rate, token (prompt/completion/total), cache read/creation,
  rata-rata response time.
- Grafik harian (reuse `Sparkline`/`MiniBars`): spend dan request per hari.
- Tabel model teratas: model, request, token, spend.
- Empty state: "Belum ada aktivitas pada rentang ini".
- Error 403/404 dari endpoint agregasi ditampilkan sebagai panel informasi, bukan toast error.

### 7.4 Tab Settings

Read-only (mengikuti UI resmi), dua kolom di layar lebar:

- Key ID, key alias, secret key (mask), team, project, organization, created at, last regenerated
  (jika ada sesi regenerate), expires ("Never" bila null), prompt caching (jika aktif), auto rotation
  (status + interval + jadwal berikutnya), spend, lifetime spend, budget (tampilan budget seperti di
  list), rate limits, model access, tags, allowed routes, metadata ringkas.
- Tombol `Edit` (kanan atas kartu) hanya muncul untuk user yang boleh mengedit.
- Mode edit menampilkan form (bagian 8) dengan footer sticky Cancel/Save.

## 8. Form edit

### 8.1 Sumber nilai

Form diisi dari objek key (`/key/list` atau `/key/info`). Nilai turunan:

- `budget_duration`: `""`/null berarti tanpa reset.
- `duration`: `null`/kosong berarti never expire; kalau diisi, hitung `expires` baru.
- `allowed_routes`: array; UI menampilkan sebagai key type (`default`/`llm_api`/`management`) plus input
  teks comma-separated untuk route lain.
- `metadata`: JSON textarea; `tags` dipisah dari metadata saat submit.
- Limit per model/tag dan budget windows direpresentasikan sebagai baris editor, diserialisasi ulang
  saat submit.

### 8.2 Field wajib fase 1 (non-enterprise)

| Field UI | Payload `/key/update` | Catatan |
| --- | --- | --- |
| Key alias | `key_alias` | string |
| Models | `models` | multiselect; sentinel `all-team-models`/`all-proxy-models` |
| Key type | `allowed_routes` | `""` → `[]`, `llm_api` → `["llm_api_routes"]`, `management` → `["management_routes"]` + kosongkan models |
| Allowed IPs | `allowed_ips` | admin saja; kirim hanya jika berubah |
| Max budget | `max_budget` | 0/kosong → `null` |
| Soft budget | `soft_budget` | 0/kosong → `null` |
| Reset budget | `budget_duration` | `1h`, `24h`, `7d`, `30d`, `1mo`, `""` |
| TPM / RPM / TPD | `tpm_limit`, `rpm_limit`, `tpd_limit` | 0/kosong → `null` |
| Max parallel | `max_parallel_requests` | 0/kosong → `null` |
| Throttle on budget | `throttle_on_budget_exceeded` | boolean, disimpan di metadata |
| Prompt caching | `enable_prompt_caching` | boolean, metadata |
| Tags | `tags` | array, metadata |
| Team | `team_id` | select dari `app.data.teams` |
| Metadata | `metadata` | JSON; validasi parse, tolak bila bukan objek |
| Expiry | `duration` | string `30d`/`1h`/custom; kosong → never expire |
| Auto rotate | `auto_rotate`, `rotation_interval` | boolean + interval |

### 8.3 Field lanjutan (fase 2, read-only di fase 1)

Budget windows (`budget_limits`), per-model max budget (`model_max_budget`), budget fallbacks
(`budget_fallbacks`), per-model limits (`model_tpm_limit`, `model_rpm_limit`), per-tag limit
(`tag_rpm_limit`), alert email threshold (`max_budget_alert_emails`), logging settings
(`logging_settings`, `disabled_callbacks`), router settings (`router_settings`).

Keputusan: di fase 1 field ini hanya ditampilkan di tab Overview (jika ada), tidak punya editor, dan
tidak pernah dikirim di patch. Editor terstruktur untuk ketujuh field ditunda ke fase 2 supaya
fase 1 selesai tanpa tujuh sub-form yang belum dibutuhkan.

### 8.4 Field enterprise

Guardrails, policies, prompts, access groups, passthrough routes, vector stores, MCP servers/toolsets,
agents, skills. Hanya dirender bila `premiumUser`/capability mengizinkan dan datanya tersedia di
deployment. Bila tidak, field tidak ditampilkan dan tidak dikirim.

### 8.5 Aturan submit (wajib, ini yang mencegah 403 dan bug)

- Kirim hanya field yang berubah (dirty), plus identifier `key: <token_id>`.
- `allowed_routes` yang tidak berubah tidak dikirim (backend menolak non-admin yang mengirim ulang).
- `budget_limits` hanya dikirim jika isinya berubah; `[]` hanya dikirim saat pengguna menghapus semua
  window.
- Field premium yang kosong dan sebelumnya kosong tidak dikirim.
- Boolean premium hanya dikirim dengan nilai aslinya (bukan `false` default form).
- `metadata` dikirim utuh hanya jika berubah; kalau tidak, jangan sertakan.
- `budget_duration` yang dihapus dikirim `null` (bukan string kosong).
- Setelah sukses: merge respons ke state, refetch `/key/list` (total, sort, filter bisa berubah),
  toast "Key diperbarui".

### 8.6 Validasi

- Angka budget/limit minimal 0; kosong berarti tanpa limit.
- `budget_duration` harus salah satu nilai yang didukung atau string valid `\d+(s|m|h|d|mo)`.
- `duration` harus format yang sama; tampilkan preview `expires` (UTC) sebelum simpan.
- `allowed_ips` validasi tiap entri sebagai IP/CIDR saat submit (backend menolak dengan 400).
- Metadata harus JSON object; error inline di bawah field, bukan toast.
- Tombol Save disable saat request berjalan; tampilkan spinner.

## 9. Perubahan di kode Svelte

### 9.1 Tipe dan data layer

- `src/types.ts`: tambah `KeyRecord` (field lengkap yang dipakai UI, minimal 60 field dari
  `/key/list`) dan simpan sebagai `ApiKey.raw: KeyRecord`. `ApiKey` tetap berisi field tampilan
  (`alias`, `prefix`, `spend`, `budget`, `status`, ...) agar tabel tidak berubah.
- `src/lib/litellm.ts`:
  - `fetchKeyInfo(config, token)` → `GET /key/info?key=`.
  - `fetchKeyList` menerima opsi `page/size/sort/filter/status/search/expand` dan mengembalikan
    envelope; `loadCoreData` tetap memakai jalur lama atau ditingkatkan ke pagination server.
  - `updateVirtualKey` diganti `updateKeyFields(config, token, patch)` yang mengirim patch eksplisit.
  - `regenerateKey` mengembalikan `{key, token_id}` dan dipakai untuk memperbarui URL.
  - `fetchKeyActivity(config, token, range)` → `/user/daily/activity/aggregated`.
  - `fetchUserInfo(config, userId)` → `/v2/user/info`.
- `src/lib/app.svelte.ts`: `updateKey` menerima patch parsial, merge ke `app.data.keys`, refetch.
- `src/lib/analytics.ts`: helper `appliedBudgets(key, team, org, user, member)` dan
  `keyStatus(key, now)`.

### 9.2 Komponen

Baru:

- `src/components/keys/KeyDetail.svelte` — shell detail: header + tab + aksi.
- `src/components/keys/KeyDetailHeader.svelte`
- `src/components/keys/KeyOverviewTab.svelte`
- `src/components/keys/KeyActivityTab.svelte`
- `src/components/keys/KeySettingsTab.svelte`
- `src/components/keys/KeyEditForm.svelte`
- `src/components/keys/RegenerateKeyModal.svelte`
- `src/components/keys/BudgetMeter.svelte` (meter + teks, dipakai ulang)

Diubah:

- `src/components/Keys.svelte` — list saja; klik baris membuka detail; kolom Actions dan seluruh
  tombol per baris dihapus; handler block/regenerate/reset/revoke dipindah ke komponen detail; filter
  search/status/environment dibaca dari URL.
- `src/components/EditLimitsModal.svelte` — dihapus; edit hanya lewat tab Settings (`KeyEditForm`).
- `src/routes/keys/+page.svelte` — baca `page.url.searchParams` untuk `key`/`tab`/filter, render list
  atau detail; props `onUpdateKey`, `onRevokeKey`, `onCreateKey` tetap dipakai untuk create dan aksi
  detail (atau dipindah ke handler di halaman).
- `src/app.css` — tambahan utilitas kecil bila perlu; utamakan kelas yang sudah ada (`panel`, `badge`,
  `input`, `select`, `progress-track`, `text-px*`).

## 10. Permission

- `canModifyKey`: proxy admin, team admin untuk team key, atau pemilik key (bukan `Internal Viewer`).
- `canEditSettings`: `canModifyKey`, atau user team member dengan permission `/key/update` untuk key
  tanpa owner.
- Aksi spesifik: regenerate/destructive admin-oriented mengikuti aturan UI resmi; kalau ragu, sembunyikan
  tombol daripada menampilkan aksi yang akan 403.
- Deployment ini single-user BYOK, jadi fase 1 boleh mengasumsikan admin, tetapi komponen tetap punya
  prop `canEdit`/`canDelete` agar tidak perlu refactor saat multi-user.

## 11. UX dan keamanan

- Secret (`token`) tidak pernah disimpan ke localStorage; hanya di memori. Secret hasil regenerate
  ditampilkan sekali di modal dengan tombol copy dan peringatan.
- Semua ID panjang di-middle-truncate; copy memakai nilai penuh.
- Konfirmasi wajib untuk delete, block, reset spend, regenerate.
- Error API ditampilkan di dalam form/dialog (bukan hanya toast), pesan dari backend di-parse.
- Format uang pakai `money()` yang ada; angka besar pakai `compactNumber`; waktu relatif pakai
  `relativeTime`/`dateLabel`.
- Aksesibilitas: baris tabel bisa difokus dan diaktifkan keyboard; role `dialog` untuk modal; tab
  memakai `role="tablist"`/`tab`/`tabpanel` (bisa pakai tombol + `aria-selected`).

## 12. Non-goals

- Lens, Savings, Auto-router usage, bulk actions, create key redesign, perubahan endpoint backend.
- Menyimpan secret key atau menampilkannya kembali setelah halaman ditutup.

## 13. Acceptance criteria

1. Klik baris di `/keys` membuka detail; URL memuat `?key=` dan reload tetap di detail. Baris tidak
   punya tombol aksi; semua aksi ada di header detail.
2. Back/ESC kembali ke list; tab yang dipilih tersimpan di URL.
3. Header menampilkan alias, status, owner, team/org/project, secret mask, key ID, dan aksi yang benar.
4. Tab Overview menampilkan Spend (periode, lifetime, can-still-spend, applied budgets), Lifecycle,
   Rate limits (jika ada), Access, Guardrails/Logging (jika ada), Other settings, dan strip belum di-set.
5. Tab Activity menampilkan metrik dan grafik untuk rentang tanggal; ganti rentang memuat ulang data.
6. Tab Settings menampilkan fakta read-only dan tombol Edit untuk user yang berhak.
7. Simpan edit hanya mengirim field berubah; respons merged; list refetch; toast sukses; nilai baru
   terlihat di Overview/Settings tanpa reload penuh.
8. Regenerate menampilkan secret baru sekali, memperbarui token di URL, dan list memakai key baru.
9. Block/unblock, reset spend, delete bekerja dan state UI konsisten setelahnya.
10. Tidak ada secret di localStorage; `npm run check` 0 error/warning; build sukses.
11. Smoke test Playwright di proxy live: buka detail, pindah tab, edit satu field (mis. alias), simpan,
    verifikasi via `/key/list`, lalu kembalikan nilai. Smoke test dijalankan ad-hoc lewat Playwright MCP
    (script di `/tmp/opencode`), tidak menambah dependency atau folder e2e ke repo.

## 14. Rencana kerja

1. Tipe `KeyRecord` + normalisasi + fungsi API baru.
2. Shell detail + URL state + header + back.
3. Overview tab dan kartu-kartunya.
4. Activity tab.
5. Settings read-only + form edit + aturan dirty payload.
6. Aksi regenerate/block/reset/delete + modal.
7. Gating permission, skeleton, error states, polish.
8. Test: `npm run check`, `npm run build`, smoke Playwright dengan key uji, verifikasi data di proxy.

## 15. Keputusan yang saya ambil (bisa dikoreksi)

- Detail full-page dengan query param, bukan drawer atau route dinamis.
- Tab fase 1: Overview, Activity, Settings. Lens/Savings/Auto-router ditunda.
- Field enterprise disembunyikan sampai ada bukti deployment ini mengaktifkannya.
- `/key/update` mengirim `key: token_id` eksplisit (bukan `token` seperti UI resmi).
- Pagination/sort/filter server-side untuk list tetap dipertahankan seperti sekarang (100 key pertama)
  pada fase 1; upgrade ke server-side penuh bisa menyusul tanpa mengubah detail.
- Organization dan project: `loadCoreData` belum memuat organizations, dan key buatan dashboard ini
  menyimpan label project di `metadata.project` dengan `project_id` null. Fase 1 menampilkan
  `organization_id` apa adanya (tanpa link) dan project dari `metadata.project` fallback `project_id`;
  applied budgets fase 1 mencakup Key, Team, Team member, dan User (scope Organization menyusul saat
  data organizations dimuat).
- `key_name` ditampilkan read-only tanpa tombol copy; tombol copy hanya untuk key ID.
- Smoke test Playwright bersifat ad-hoc, bukan suite e2e yang di-commit.
- Tombol aksi per baris di tabel list dihapus (1:1 dengan UI resmi: baris hanya navigasi); semua aksi
  ada di header detail. `EditLimitsModal.svelte` dihapus.
- Filter list (search, status, environment) disimpan di URL supaya kembali dari detail tidak
  menghapus filter.
