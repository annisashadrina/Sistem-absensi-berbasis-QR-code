FROM node:22-bookworm-slim

WORKDIR /app
ENV TZ=Asia/Jakarta

COPY package*.json ./
RUN npm ci --omit=dev
COPY db ./db
COPY src ./src
COPY public ./public
RUN mkdir -p /app/data/postgres /app/uploads

EXPOSE 1116
CMD ["sh", "-c", "npm run migrate && exec npm start"]
