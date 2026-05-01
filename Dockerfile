# Frontend build
FROM node:20 AS frontend
WORKDIR /frontend
COPY frontend/package.json .
RUN npm install
COPY frontend/ .
RUN npm run build

# Backend
FROM node:20
WORKDIR /app
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json .
RUN npm install --production
COPY server.js .
COPY --from=frontend /frontend/../public /app/public
ENV NODE_ENV=production
VOLUME /app/data
CMD ["node", "server.js"]
