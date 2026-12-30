FROM node:22-alpine

WORKDIR /app

COPY bin ./bin
COPY src ./src
COPY lib ./lib
COPY examples ./examples

ENV NODE_ENV=production
ENV NODE_OPTIONS=--max-old-space-size=160

CMD ["node", "bin/moss.js", "examples/rename_bot.moss"]
