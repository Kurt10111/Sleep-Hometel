# Sleep Hometel: one container runs the API and serves the built web app.
#   docker build -t sleep-hometel .
# See docs/DEPLOY.md.

# ---- build the web app ----
FROM node:20-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- runtime ----
FROM node:20-alpine
ENV NODE_ENV=production PORT=4000
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/ ./
COPY database/ /app/database/
COPY --from=web /app/web/dist /app/web/dist
RUN mkdir -p uploads private/proofs && chown -R node:node uploads private
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "src/server.js"]
