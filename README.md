# 🏥 Clinic Booking Platform - Backend

Hệ thống Backend cho nền tảng **Đặt lịch khám và Quản lý phòng khám trực tuyến**, xây dựng bằng **Node.js, Express 5, TypeScript, Prisma ORM, MySQL (Aiven Cloud)**, đóng gói bằng **Docker** và tự động hóa kiểm thử/build image qua **GitHub Actions + GHCR**.

---

## 📋 Yêu cầu môi trường

- **Chạy bằng Docker (khuyên dùng):** chỉ cần cài **Git** và **Docker Desktop** (đang chạy `Engine running`).
- **Chạy trực tiếp không qua Docker:** cài thêm **Node.js >= 20** (khớp với `node:20-alpine` trong `Dockerfile`) và **npm**.

---

## ⚙️ Bước 1: Chuẩn bị file cấu hình `.env`

Copy file mẫu `.env.example` thành `.env`:

- **Windows (PowerShell / CMD):**
  ```powershell
  copy .env.example .env
  ```
- **macOS / Linux / Git Bash:**
  ```bash
  cp .env.example .env
  ```

Điền đầy đủ các biến môi trường trong `.env`:

| Nhóm | Biến môi trường | Mô tả |
|---|---|---|
| **Server** | `NODE_ENV`, `PORT`, `HOST_NAME` | Môi trường chạy, cổng mặc định `8080`, host (`localhost` khi chạy local hoặc `0.0.0.0` trong Docker) |
| **Database** | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE`, `DATABASE_URL` | Thông tin kết nối MySQL / Aiven Cloud (Prisma dùng `DATABASE_URL`) |
| **JWT** | `JWT_SECRET`, `JWT_EXPIRES_IN` | Khóa ký và thời hạn JWT access token |
| **VNPay** | `VNP_TMN_CODE`, `VNP_HASH_SECRET`, `VNP_URL_HOST`, `VNP_RETURN_URL` | Cấu hình cổng thanh toán VNPay Sandbox |
| **Cloudinary** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_API_URL` | Lưu trữ hình ảnh upload |

> 🔒 **Bảo mật:** File `.env` đã nằm trong `.gitignore` và `.dockerignore`. Tuyệt đối không commit `.env` lên Git và không đưa secrets vào Docker image — chỉ nạp lúc chạy container.

---

## 🚀 Hướng dẫn chạy dự án

### Cách 1: Chạy bằng Docker Compose (khuyên dùng)

1. Build và khởi động container ở chế độ nền:
   ```bash
   docker compose up -d --build
   ```
   Container `clinic_backend` sẽ tự động:
   - Nạp biến môi trường từ `.env` ở runtime (`env_file`).
   - Đồng bộ schema database qua `npx prisma db push --skip-generate`.
   - Khởi chạy server Express từ `dist/main.js` trên cổng `8080` và tự động seed dữ liệu mẫu nếu database chưa có dữ liệu.

2. Khi kéo code mới từ Git về:
   ```bash
   git pull
   docker compose up -d --build
   ```

3. Các lệnh quản lý Docker thường dùng:
   ```bash
   # Xem log realtime của backend
   docker compose logs -f backend

   # Kiểm tra trạng thái container
   docker compose ps

   # Bật lại (khi không sửa Dockerfile / code)
   docker compose up -d

   # Khởi động lại dịch vụ
   docker compose restart

   # Tắt container
   docker compose down
   ```

> 🖱️ **Trên Docker Desktop:** Mở mục **Containers** $\rightarrow$ tìm nhóm dự án chứa container `clinic_backend` (`8080:8080`) để Start/Stop hoặc bấm thẳng vào link cổng `8080:8080`.

---

### Cách 2: Chạy trực tiếp bằng Node.js (Development / Local Build)

1. Cài đặt thư viện:
   ```bash
   npm ci
   ```
2. Sinh Prisma Client và đồng bộ schema lên database:
   ```bash
   npx prisma generate
   npx prisma db push
   ```
3. Chạy chế độ phát triển (hot-reload với `tsx`):
   ```bash
   npm run dev
   ```
4. Hoặc biên dịch TypeScript và chạy bản production:
   ```bash
   npm run build
   npm start
   ```

---

### Cách 3: Chạy từ Docker Image trên GitHub Container Registry (GHCR)

Sau khi workflow CD build và push image lên GHCR, có thể kéo image về chạy trực tiếp mà không cần build lại source:

```bash
docker pull ghcr.io/clinic-booking-platform/clinic-booking-platform-backend:latest

docker run -d \
  --name clinic_backend \
  --restart unless-stopped \
  -p 8080:8080 \
  --env-file .env \
  -e NODE_ENV=production \
  -e PORT=8080 \
  -e HOST_NAME=0.0.0.0 \
  ghcr.io/clinic-booking-platform/clinic-booking-platform-backend:latest
```

---

## 🌐 Địa chỉ truy cập & Tài liệu API

| Dịch vụ | Địa chỉ | Ghi chú |
|---|---|---|
| **Backend API** | [http://localhost:8080](http://localhost:8080) | Base URL gọi API cho Frontend / Postman |
| **Swagger UI** | [http://localhost:8080/api-docs](http://localhost:8080/api-docs) | Tài liệu API tương tác |
| **Swagger JSON** | [http://localhost:8080/api-docs-json](http://localhost:8080/api-docs-json) | OpenAPI JSON & endpoint kiểm tra healthcheck |
| **Database Cloud (Aiven)** | [console.aiven.io](https://console.aiven.io/) | MySQL Cloud dùng chung cho nhóm |

---

## 🔄 Quy trình Git & CI/CD (GitHub Actions)

Luồng nhánh khuyến nghị: `feature/*` (hoặc `setting/*`) $\rightarrow$ Pull Request vào `develop` $\rightarrow$ Pull Request vào `main`.

- **CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)):**
  - Kích hoạt khi `push` hoặc `pull_request` vào `develop` và `main`.
  - Thực hiện: `npm ci` $\rightarrow$ `npx prisma validate` *(dùng chuỗi `DATABASE_URL` giả lập để kiểm tra cú pháp offline)* $\rightarrow$ `npx prisma generate` $\rightarrow$ `npx tsc --noEmit` $\rightarrow$ `npm run build` $\rightarrow$ build kiểm tra `Dockerfile`.
- **CD ([.github/workflows/cd.yml](.github/workflows/cd.yml)):**
  - Kích hoạt tự động sau khi workflow `CI` thành công trên nhánh `main` (`push`).
  - Build Docker image từ commit đã qua CI và đẩy lên `ghcr.io/clinic-booking-platform/clinic-booking-platform-backend` với 2 tag `:latest` và `:sha-<7-ký-tự>`.

---

## 🗄️ Hướng dẫn kết nối Database Aiven bằng DBeaver

1. Mở **DBeaver** $\rightarrow$ bấm **New Database Connection** 🔌 $\rightarrow$ chọn **MySQL**.
2. Nhập thông tin kết nối (xem giá trị cụ thể trong `.env` hoặc hỏi nhóm trưởng):
   - **Host / Port / Database / Username / Password:** tương ứng `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USER`, `DB_PASSWORD`.
3. **Cấu hình SSL (Bắt buộc đối với Aiven):**
   - **Cách nhanh nhất (khuyên dùng):**
     - Tab **SSL**: bỏ tích *Use SSL*.
     - Tab **Driver properties**: đặt `sslMode` = `REQUIRED` và `allowPublicKeyRetrieval` = `true`.
   - **Hoặc dùng file chứng chỉ:**
     - Tab **SSL**: tích chọn *Use SSL* và trỏ **CA Certificate** tới file `ca.pem` tải từ Aiven.
4. Bấm **Test Connection** $\rightarrow$ báo thành công thì bấm **Finish**.

---

## 👥 Tài khoản kiểm thử mẫu (Có sẵn sau khi seed)

Mật khẩu mặc định của các tài khoản mẫu: **`123456`**

- **Quản trị viên (Admin):** `admin@gmail.com`
- **Bác sĩ (Doctor):** `bs.an.nguyen@phongkham.vn`
- **Bệnh nhân (User):** `test01@gmail.com`
