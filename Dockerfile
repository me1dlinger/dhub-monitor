FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    TZ=Asia/Shanghai

# tzdata is required for zoneinfo on the slim image.
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime

WORKDIR /app/python

COPY python/requirements.txt /app/python/requirements.txt
RUN pip install --no-cache-dir -r /app/python/requirements.txt

COPY python /app/python

# Run as an unprivileged user. The data directory must be writable by UID
# 1000; when the project is bind-mounted, ensure its ownership matches.
RUN mkdir -p /app/python/data \
    && useradd --uid 1000 --create-home --shell /usr/sbin/nologin app \
    && chown -R app:app /app
USER app

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:5000/api/health', timeout=4).status == 200 else 1)"

# One process tree: gunicorn serves HTTP and app.py starts the scheduler on
# import. A worker crash is respawned by the gunicorn master; a container crash
# is restarted by the compose restart policy.
CMD ["gunicorn", "--workers", "1", "--threads", "8", "--timeout", "120", \
     "--graceful-timeout", "30", "--access-logfile", "-", "--error-logfile", "-", \
     "--bind", "0.0.0.0:5000", "app:app"]
