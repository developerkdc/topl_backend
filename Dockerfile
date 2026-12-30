# Node 20 matches frontend CI; supports Mongoose 8 and Puppeteer 24.
FROM node:20-bookworm AS base

# Chromium for Puppeteer PDF generation (see utils/generatePDF/generatePDFBuffer.js).
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    chromium \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxrandr2 \
    libxshmfence1 \
  && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --omit=dev \
  && npm cache clean --force

COPY . .

# Fix legacy filename case mismatch (Windows vs Linux).
# Keeps the original application source code unchanged.
RUN printf 'export { default } from "./ApiError.js";\n' > utils/errors/apiError.js

# Runtime data lives on volumes (public/, upload/); ensure mount points exist when empty.
RUN mkdir -p public upload \
  && chown -R node:node /app

USER node

EXPOSE 2000

ENV NODE_ENV=production

CMD ["node", "index.js"]