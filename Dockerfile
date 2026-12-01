# Stage 1: Build TypeScript source code and prune production dependencies
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency definition files
COPY package*.json tsconfig.json ./

# Install all dependencies (including devDependencies required for tsc build)
RUN npm ci

# Copy TypeScript source code and server entrypoint
COPY src ./src
COPY server.ts ./

# Build the project, prune devDependencies, and remove unused artifacts
RUN npm run build \
  && npm prune --omit=dev \
  && npm cache clean --force \
  && rm -rf node_modules/pdf-parse/test \
            node_modules/pdf-parse/lib/pdf.js/v1.9.426 \
            node_modules/pdf-parse/lib/pdf.js/v1.10.88 \
            node_modules/pdf-parse/lib/pdf.js/v2.0.550 \
            node_modules/openai/src \
  && find node_modules -type f \( -name "*.map" -o -name "*.d.ts" -o -name "*.d.mts" -o -name "*.d.cts" -o -name "*.md" -o -name "*.markdown" \) -delete

# Stage 2: Minimal Alpine + Node.js production runner
FROM alpine:3.21 AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=6001

# Install Node.js runtime (without npm/yarn/headers), create non-root user, and prepare uploads dir
RUN apk add --no-cache nodejs \
  && addgroup -g 1000 -S node \
  && adduser -u 1000 -S node -G node \
  && mkdir -p /app/uploads \
  && chown -R node:node /app

# Copy runtime artifacts directly with node ownership to avoid layer duplication
COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node public ./public

# Switch to standard non-root node user
USER node

# Expose Node.js application port
EXPOSE 6001

# Health check using BusyBox wget (built into Alpine)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://localhost:${PORT}/api/health || exit 1

# Start the Node.js production server
CMD ["node", "dist/server.js"]
