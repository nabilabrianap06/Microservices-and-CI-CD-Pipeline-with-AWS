FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
RUN wget -O /etc/ssl/certs/amazon-rds.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
COPY --chown=node:node . .
USER node
EXPOSE 8080
CMD ["node","index.js"]
