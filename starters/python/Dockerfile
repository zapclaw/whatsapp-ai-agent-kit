# Build from the repository root so the instructions file is included:
#   docker build -f starters/python/Dockerfile -t whatsapp-ai-agent .
FROM python:3.15-slim
WORKDIR /app/starters/python
COPY starters/python/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY starters/python/app ./app
COPY agent /app/agent
ENV HOST=0.0.0.0 PORT=3000 PYTHONUNBUFFERED=1
EXPOSE 3000
RUN useradd --create-home agent
USER agent
CMD ["python", "-m", "app.server"]
