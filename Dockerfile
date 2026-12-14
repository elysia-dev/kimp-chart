# Microsoft 공식 Playwright 이미지 사용 (Chromium 포함)
FROM mcr.microsoft.com/playwright:v1.57.0-noble

# xvfb 설치 (가상 디스플레이 - headed 브라우저용)
RUN apt-get update && apt-get install -y xvfb && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@10.17.1

WORKDIR /app

COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma/

# 의존성 설치 (playwright 브라우저는 이미지에 포함됨)
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN pnpm install --frozen-lockfile

COPY . .

# prisma generate는 스키마만 필요하므로 더미 URL 사용
ENV DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy"
RUN pnpm run build

RUN chmod +x start.sh

# xvfb-run으로 가상 디스플레이 제공 (headed 브라우저 지원)
CMD ["./start.sh"]
