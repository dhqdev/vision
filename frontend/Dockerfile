# syntax=docker/dockerfile:1.7
# Vision web — static SPA served by nginx, which also proxies /api to the API.
# The JavaScript build is architecture independent, so it runs once on the
# build platform; only the nginx stage is per target platform.

ARG NODE_IMAGE=node:22-alpine
ARG NGINX_IMAGE=nginx:stable-alpine

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
ARG VERSION=dev
ENV VITE_APP_VERSION=$VERSION
RUN npm run build

FROM ${NGINX_IMAGE}
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
# Address of the API container (docker compose service name by default).
ENV VISION_API_UPSTREAM=http://api:8080
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
