# Build context: gateway/
FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG VERSION=dev
ENV CGO_ENABLED=0
RUN go build -trimpath -ldflags "-s -w -X github.com/p-arndt/uprox/gateway/internal/buildinfo.Version=${VERSION}" -o /out/gateway ./cmd/gateway

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/gateway /gateway
USER 65532:65532
EXPOSE 8080
# scratch has no shell, so the binary probes itself.
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s CMD ["/gateway", "healthcheck"]
ENTRYPOINT ["/gateway"]
