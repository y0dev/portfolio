# The dashboard for your own machine. compose.yaml builds and runs it.
FROM node:22-slim AS build
WORKDIR /app/dashboard
COPY dashboard/package.json dashboard/package-lock.json ./
# Install scripts are only needed by the Cloudflare tools, which stay out of the image
RUN npm ci --ignore-scripts --no-audit --no-fund
# The site's own files look for packages in the repository root
RUN ln -s dashboard/node_modules /app/node_modules
COPY scripts/content /app/scripts/content
COPY src /app/src
# The preview includes the styles that articles use
COPY content /app/content
COPY dashboard/index.html dashboard/preview.html dashboard/tsconfig.json dashboard/vite.config.ts dashboard/vite.server.config.ts ./
COPY dashboard/src ./src
COPY dashboard/worker ./worker
COPY dashboard/server ./server
RUN npm run build && npm run build:server

FROM node:22-slim
# One of the packages mentions an experimental part of Node that the dashboard doesn't use
ENV NODE_OPTIONS=--disable-warning=ExperimentalWarning
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 GITHUB_PRIVATE_KEY_FILE=/run/secrets/github-key.pem
WORKDIR /app
COPY --from=build /app/dashboard/dist ./dist
COPY --from=build /app/dashboard/dist-server ./dist-server
USER node
EXPOSE 4000
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist-server/main.mjs"]
