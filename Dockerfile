FROM node:22-alpine

RUN apk add --no-cache git curl

RUN npm install -g @anthropic-ai/claude-code

# Pre-accept ToS at multiple possible HOME locations
RUN echo '{"hasCompletedOnboarding":true,"hasAcknowledgedMdmPolicy":true}' > /root/.claude.json \
    && echo '{"hasCompletedOnboarding":true,"hasAcknowledgedMdmPolicy":true}' > /.claude.json \
    && echo '{"hasCompletedOnboarding":true,"hasAcknowledgedMdmPolicy":true}' > /tmp/.claude.json

WORKDIR /app
COPY server.js /app/server.js

ENV HOME=/root
EXPOSE 8080

CMD ["node", "/app/server.js"]
