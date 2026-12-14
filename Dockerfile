FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY src/ src/
COPY public/ public/
RUN npm run build

FROM python:3.11-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TABUTUNE_DATA_DIR=/data
WORKDIR /app
COPY requirements.txt ./
ARG WITH_MLFLOW=0
RUN if [ "$WITH_MLFLOW" = "1" ]; then \
        python -m pip install --no-cache-dir -r requirements.txt \
            mlflow-skinny==3.18.1 alembic==1.20.1 sqlalchemy==2.0.49; \
    else \
        python -m pip install --no-cache-dir -r requirements.txt; \
    fi \
    && useradd --uid 10001 --user-group --create-home tabutune \
    && mkdir /data && chown tabutune:tabutune /data
COPY server.py engine.py benchmark.py mlflow_tracking.py ./
COPY --from=web /web/dist/ dist/
USER tabutune
VOLUME ["/data"]
EXPOSE 8096
CMD ["python", "-m", "uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8096", "--workers", "1"]
