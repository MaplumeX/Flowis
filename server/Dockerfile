# syntax=docker/dockerfile:1

FROM rust:1-slim-bookworm AS builder

WORKDIR /src

# Build dependency layer first for better cache reuse.
COPY server/Cargo.toml server/Cargo.lock ./server/
RUN mkdir -p server/src \
    && echo "fn main() {}" > server/src/main.rs \
    && echo "" > server/src/lib.rs \
    && cargo build --manifest-path server/Cargo.toml --release \
    && rm -rf server/src

COPY server/src ./server/src
RUN touch server/src/main.rs server/src/lib.rs \
    && cargo build --manifest-path server/Cargo.toml --release --locked \
    && cp server/target/release/flowis-server /usr/local/bin/flowis-server

FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 flowis \
    && useradd --system --uid 10001 --gid flowis --home-dir /data --no-create-home flowis \
    && mkdir -p /data \
    && chown -R flowis:flowis /data

COPY --from=builder /usr/local/bin/flowis-server /usr/local/bin/flowis-server

ENV FLOWIS_BIND=0.0.0.0:8080
ENV FLOWIS_DATA_DIR=/data
ENV FLOWIS_ALLOW_REGISTRATION=true

USER flowis:flowis
WORKDIR /data
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD ["/usr/local/bin/flowis-server", "healthcheck"]

ENTRYPOINT ["/usr/local/bin/flowis-server"]
CMD ["serve"]
