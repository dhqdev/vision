# syntax=docker/dockerfile:1.7
# Vision API — multi-arch image (linux/amd64, linux/arm64).
# Go cross-compiles on the build machine's native platform (fast, no QEMU);
# only the small runtime stage (apk add ffmpeg) runs for the target platform.

# Base images can be overridden, e.g. to use a mirror:
#   --build-arg GO_IMAGE=public.ecr.aws/docker/library/golang:1.26-alpine
ARG GO_IMAGE=golang:1.26-alpine
ARG RUNTIME_IMAGE=alpine:3.22

FROM --platform=$BUILDPLATFORM ${GO_IMAGE} AS build
ARG TARGETOS
ARG TARGETARCH
ARG TARGETVARIANT
ARG VERSION=dev
ARG COMMIT=none
ARG BUILD_DATE=unknown
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    GOARM="${TARGETVARIANT#v}" CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" \
    go build -trimpath \
      -ldflags "-s -w \
        -X github.com/dhqdev/vision/backend/internal/version.Version=${VERSION} \
        -X github.com/dhqdev/vision/backend/internal/version.Commit=${COMMIT} \
        -X github.com/dhqdev/vision/backend/internal/version.Date=${BUILD_DATE}" \
      -o /out/vision ./cmd/vision

FROM ${RUNTIME_IMAGE}
RUN apk add --no-cache ca-certificates tzdata ffmpeg \
 && adduser -D -H -u 10001 vision \
 && mkdir -p /data \
 && chown vision:vision /data
COPY --from=build /out/vision /usr/local/bin/vision
ENV VISION_ADDR=:8080 \
    VISION_DATA_DIR=/data \
    VISION_LOG_FORMAT=json
VOLUME ["/data"]
# 8080: HTTP API · 42069: BitTorrent (TCP + UDP)
EXPOSE 8080 42069/tcp 42069/udp
USER vision
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["vision", "healthcheck"]
ENTRYPOINT ["vision"]
