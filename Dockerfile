FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    AIVEO3_DATA_DIR=/app/data \
    PORT=5000

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libjpeg62-turbo \
    zlib1g \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY AIveo3_backend/requirements.txt /app/AIveo3_backend/requirements.txt
RUN pip install --no-cache-dir -r /app/AIveo3_backend/requirements.txt

COPY AIveo3_backend /app/AIveo3_backend
COPY Veo3_frontend /app/Veo3_frontend
COPY AIveo3_Logo.png /app/AIveo3_Logo.png

RUN mkdir -p /app/Veo3_frontend/vendor && \
    if [ ! -f /app/Veo3_frontend/vendor/hls.min.js ]; then \
      curl -fsSL https://registry.npmmirror.com/hls.js/1.5.18/files/dist/hls.min.js -o /app/Veo3_frontend/vendor/hls.min.js || \
      curl -fsSL https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js -o /app/Veo3_frontend/vendor/hls.min.js || \
      curl -fsSL https://unpkg.com/hls.js@1.5.18/dist/hls.min.js -o /app/Veo3_frontend/vendor/hls.min.js; \
    fi

RUN python3 /app/AIveo3_backend/scripts/generate_assets.py && mkdir -p /app/data

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT}/api/health || exit 1

WORKDIR /app/AIveo3_backend
CMD ["sh", "-c", "gunicorn -w ${GUNICORN_WORKERS:-2} --threads ${GUNICORN_THREADS:-4} --timeout 300 -b 0.0.0.0:${PORT:-5000} app:app"]
