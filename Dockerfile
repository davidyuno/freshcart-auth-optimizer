FROM node:20-alpine

WORKDIR /app

# Install dependencies first (layer cache)
COPY package.json ./
RUN npm install --omit=dev

# Copy source
COPY src/ ./src/
COPY scripts/ ./scripts/

# Create data directory for generated/uploaded transactions
RUN mkdir -p data

# Generate synthetic test data at build time
RUN node scripts/generateData.js

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

CMD ["node", "src/app.js"]
