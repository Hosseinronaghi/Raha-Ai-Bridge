FROM node:24-bookworm-slim
WORKDIR /opt/raha
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund
COPY app.mjs ./
COPY lib ./lib
COPY ui ./ui
RUN mkdir /data && chown node:node /data
USER node
ENV RAHA_HOME=/data
CMD ["node","app.mjs","--no-browser","--quiet"]
