FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/payment-workflow/package.json packages/payment-workflow/package.json
RUN npm install
COPY apps/api apps/api
COPY packages/payment-workflow packages/payment-workflow
RUN npm run build -w @ai-calling/payment-workflow
RUN DATABASE_URL=postgresql://ai_calling:ai_calling@localhost:5432/ai_calling npm run prisma:generate -w @ai-calling/api
RUN npm run build -w @ai-calling/api

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/packages/payment-workflow ./packages/payment-workflow
WORKDIR /app/apps/api
EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy && npm run prisma:seed && npm run start"]
