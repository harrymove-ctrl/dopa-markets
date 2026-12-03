FROM oven/bun:1.4.4 AS web-builder
WORKDIR /work
COPY package.json bun.lock ./
COPY apps/web/package.json ./apps/web/package.json
RUN bun install --frozen-lockfile
COPY apps/web ./apps/web
RUN bun --cwd apps/web build

FROM rust:1-bookworm AS rust-builder
WORKDIR /work
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY services ./services
RUN cargo build --release -p dopa-api

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* \
 && useradd -m -u 1001 dopa \
 && install -d -o dopa -g dopa /data /app/web
COPY --from=rust-builder /work/target/release/dopa-api /usr/local/bin/dopa-api
COPY --from=web-builder /work/apps/web/dist /app/web/dist
ENV DOPA_DATA_DIR=/data \
    DOPA_STATIC_DIR=/app/web/dist \
    PORT=8790
USER dopa
EXPOSE 8790
CMD ["dopa-api"]
