# L'API de Melodia, prête à héberger. Depuis la racine du dépôt :
#   docker build -f api/Dockerfile -t melodia-api . && docker run --rm -p 8787:8787 melodia-api
FROM node:22-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY package.json ./
COPY js ./js
COPY api ./api
USER node
ENV PORT=8787
EXPOSE 8787
CMD ["node", "api/serveur.js"]
