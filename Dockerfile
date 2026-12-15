FROM nginx:stable-alpine

COPY *.html sw.js manifest.webmanifest /usr/share/nginx/html/
COPY assets/ /usr/share/nginx/html/assets/
COPY nginx/default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
