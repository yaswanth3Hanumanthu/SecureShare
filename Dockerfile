FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV MONGOMS_DISABLE_POSTINSTALL=1
RUN npm install -g npm@11.19.1
COPY client/package*.json ./client/
COPY server/package*.json ./server/
RUN npm --prefix client ci && npm --prefix server ci
COPY client ./client
COPY server ./server
RUN npm --prefix client run build && npm --prefix server run build

FROM mongo:7
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app/server
COPY --from=build /app/client/dist /app/client/dist
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY server/package.json server/demo.mjs ./
ENV PORT=10000 NODE_ENV=production MONGOMS_RUNTIME_DOWNLOAD=false
USER mongodb
ENTRYPOINT ["node","--max-old-space-size=160","demo.mjs"]
