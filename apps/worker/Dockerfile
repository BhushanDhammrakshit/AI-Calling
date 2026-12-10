FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN npm install
COPY apps/api/prisma apps/api/prisma
COPY apps/worker apps/worker
RUN DATABASE_URL=postgresql://ai_calling:ai_calling@localhost:5432/ai_calling npm run prisma:generate -w @ai-calling/api
RUN npm run build -w @ai-calling/worker

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/worker/dist ./apps/worker/dist
WORKDIR /app/apps/worker
EXPOSE 3002
CMD ["node", "dist/main.js"]
