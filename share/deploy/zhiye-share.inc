# Added only in the HTTPS vhost of sync.zhaolin.online.
location ~ "^/(?:s/[A-Za-z0-9_-]{22}(?:/.*)?|api/shares(?:/[A-Za-z0-9_-]{22})?/?|zhiye-ui/(?:read\.(?:css|js)|rich\.js|reader/(?:fonts/)?[A-Za-z0-9_.-]+))$" {
  if ($host != sync.zhaolin.online) { return 404; }
  access_log off;
  gzip on;
  gzip_types text/javascript application/javascript text/css;
  gzip_comp_level 5;
  gzip_vary on;
  client_max_body_size 32m;
  proxy_request_buffering off;
  proxy_buffering off;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header Connection "";
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_pass http://127.0.0.1:18765;
}
