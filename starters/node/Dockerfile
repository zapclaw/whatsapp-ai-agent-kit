# Build from the repository root so the instructions file is included:
#   docker build -f starters/node/Dockerfile -t whatsapp-ai-agent .
FROM node:26-slim
WORKDIR /app/starters/node
COPY starters/node/package.json starters/node/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY starters/node/src ./src
COPY agent /app/agent
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
EXPOSE 3000
USER node
CMD ["node", "src/server.js"]
