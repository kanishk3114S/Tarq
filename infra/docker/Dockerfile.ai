FROM python:3.12.16-slim AS dependencies
WORKDIR /app
COPY services/ai/requirements.lock ./
RUN python -m venv /venv && /venv/bin/pip install --no-cache-dir --require-hashes --only-binary :all: -r requirements.lock

FROM python:3.12.16-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 TARQ_ROOT=/app BIND_HOST=0.0.0.0
# Recordings arrive in whatever the browser makes and become one format (UPLOAD-04).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* && ffmpeg -hide_banner -version
RUN useradd --system --uid 10001 tarq
WORKDIR /app/services/ai
COPY --from=dependencies /venv /venv
COPY config /app/config
COPY packages/contracts /app/packages/contracts
COPY services/ai/app app
USER 10001
EXPOSE 8000
CMD ["python", "-m", "app.main"]
