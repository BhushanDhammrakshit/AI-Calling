FROM node:24-alpine AS build
WORKDIR /app
COPY apps/worker/package.json package.json
RUN npm install
COPY apps/worker .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
CMD ["node", "dist/main.js"]
