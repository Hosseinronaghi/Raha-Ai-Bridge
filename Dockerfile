FROM node:24-bookworm-slim
WORKDIR /opt/raha
COPY app.mjs package.json ./
COPY lib ./lib
COPY ui ./ui
RUN mkdir /data && chown node:node /data
USER node
ENV RAHA_HOME=/data
CMD ["node","app.mjs","--no-browser","--quiet"]
