# ============================================================
# Stage 1: Build (Cài dependencies, sinh Prisma và build TypeScript)
# ============================================================
FROM node:20-alpine AS builder

WORKDIR /app

# Cài đặt OpenSSL (cho Prisma) và build tools (cho native modules trên Alpine)
RUN apk add --no-cache openssl python3 make g++

# Copy package manifests và cài toàn bộ dependencies (bao gồm devDependencies để chạy tsc)
COPY package*.json ./
RUN npm ci

# Copy schema Prisma và sinh Prisma Client
COPY prisma ./prisma
RUN npx prisma generate

# Copy cấu hình TypeScript và mã nguồn để biên dịch ra dist/
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ============================================================
# Stage 2: Production Runner (Image gọn nhẹ cho runtime)
# ============================================================
FROM node:20-alpine AS runner

WORKDIR /app

# Cài OpenSSL cho Prisma Engine
RUN apk add --no-cache openssl

# Thiết lập biến môi trường mặc định không nhạy cảm (secrets truyền lúc chạy container)
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST_NAME=0.0.0.0
ENV CHECKPOINT_DISABLE=1

# Chỉ cài production dependencies
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy schema Prisma và sinh Prisma Client cho môi trường Linux Alpine
COPY prisma ./prisma
RUN npx prisma generate

# Copy kết quả biên dịch và tài nguyên runtime từ Stage 1 / repo
COPY --from=builder /app/dist ./dist
COPY src/public ./src/public
COPY src/swagger ./src/swagger

# Chạy bằng non-root user để tăng bảo mật container
RUN chown -R node:node /app
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/api-docs-json').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Đồng bộ schema (không generate lại) và khởi chạy server
CMD ["sh", "-c", "npx prisma db push --skip-generate && node dist/main.js"]
