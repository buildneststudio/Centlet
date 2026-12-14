FROM node:24-alpine
LABEL org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /srv
COPY package*.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund
RUN mkdir -m 0700 /provision && mkdir /provision/data /keys
COPY public ./public
COPY server ./server
ENV UV_THREADPOOL_SIZE=8
EXPOSE 4175
HEALTHCHECK --interval=10s --timeout=5s --start-period=15m --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.CENTLET_LISTEN_PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/start.js"]
