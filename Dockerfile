# Loreforge: the interface is built with Vite, and Node runs the TypeScript server directly.
# Needs Node 22.18 or newer, which this image has.

# ---- 1. build the interface ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx vite build

# ---- 2. the image that runs ----
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --chown=node:node server ./server
COPY --chown=node:node shared ./shared
COPY --chown=node:node content ./content
COPY --chown=node:node helper ./helper
COPY --from=build --chown=node:node /app/dist ./dist
# Profiles, characters and packs live in /app/data, which belongs in a Docker volume.
RUN mkdir -p /app/data && chown -R node:node /app/data

ENV NODE_ENV=production
USER node
# PORT and the other settings are in the README.
CMD ["node", "server/index.ts"]
