# The complete app from one origin: the built web client plus the API.
# Build with --build-arg STEMS=1 to add neural stem separation (PyTorch, about 1 GB larger).
FROM node:26-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM python:3.12-slim
ARG STEMS=0
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY api/pyproject.toml api/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project $([ "$STEMS" = 1 ] && echo --extra stems)
COPY api/alembic.ini ./
COPY api/migrations ./migrations
COPY api/wanger ./wanger
COPY --from=web /web/dist ./web
RUN useradd --create-home --uid 10001 wanger && mkdir /data && chown wanger /data
ENV PATH=/app/.venv/bin:$PATH PYTHONPATH=/app PYTHONUNBUFFERED=1 WANGER_WEB_DIR=/app/web WANGER_STORAGE_DIR=/data/assets \
    WANGER_DATABASE_URL=sqlite:////data/wanger.db
VOLUME /data
USER wanger
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn --factory wanger.main:create_app --host 0.0.0.0 --port 8000"]
