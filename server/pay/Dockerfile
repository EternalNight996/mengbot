FROM node:24-slim
WORKDIR /app
COPY packages/contracts packages/contracts
COPY server/pay server/pay
# The catalog endpoints read these files; shipping them in the image means no recreate can leave the market empty.
COPY apps/market/data/*.json market-data/
# The client-pullable library files (catalog, packages, team manifests) are mirrored by the API too;
# the database sync below records both the items and these files.
COPY apps/market/dist/cn/files market-data/files
WORKDIR /app/server/pay
RUN npm install --omit=dev
ENV NODE_ENV=production
ENV MARKET_DATA_DIR=/app/market-data
EXPOSE 8788
CMD ["node", "--experimental-strip-types", "server.ts"]
