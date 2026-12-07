# The demo web app (pnpm app) for Render or any container host.
#   docker build -t stock-screener .
#   docker run -p 4320:4320 -e VECTOR_STORE=pinecone -e PINECONE_API_KEY=… stock-screener
# No AI key is baked in: visitors type their own in the page (see README, "Deploying the demo").
FROM node:26-slim

WORKDIR /app
# Node 25+ no longer ships corepack; install the pnpm version package.json pins.
RUN npm install -g pnpm@12.23.0

# Dependencies first, so code changes reuse this layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4320 
EXPOSE 4320

# Run node directly (not via pnpm) so SIGTERM from the host reaches the server.
CMD ["node", "--import", "tsx", "scripts/app-server.ts"]
