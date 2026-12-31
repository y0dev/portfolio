#!/usr/bin/env bash
# CI: builds and starts the real container with made-up settings, and checks that it is locked.
set -euo pipefail
cd "$(dirname "$0")"
if [ -e settings.env ] || [ -e github-key.pem ]; then
  echo "This would replace your own settings. It is only meant for CI." >&2
  exit 1
fi
fail() { echo "::error::$1"; docker compose logs; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
url=http://localhost:4000

openssl genrsa -traditional -out github-key.pem 2048 2> /dev/null
chmod 600 github-key.pem
hash=$(node --no-warnings -e "import('../server/sign-in.ts').then(async (m) => console.log(await m.hashPassword('only used in this check')))")
printf 'DASHBOARD_PASSWORD_HASH=%s\nGITHUB_APP_ID=1\nGITHUB_INSTALLATION_ID=1\n' "$hash" > settings.env
printf 'DASHBOARD_UID=%s\nDASHBOARD_GID=%s\n' "$(id -u)" "$(id -g)" > .env

docker compose build
docker compose up -d --wait || fail "The container didn't start"

[ "$(status $url/login)" = 200 ] || fail "No sign-in page"
[ "$(status $url/)" = 303 ] || fail "The dashboard opened without signing in"
[ "$(status $url/api/content)" = 401 ] || fail "The API answered without signing in"
curl -s -o /dev/null -c cookies -H 'Sec-Fetch-Site: same-origin' --data-urlencode 'password=only used in this check' $url/login
[ "$(status -b cookies $url/)" = 200 ] || fail "Signing in didn't work"
[ "$(status -b cookies $url/preview.html)" = 200 ] || fail "The preview is missing"

[ "$(docker compose port dashboard 4000)" = 127.0.0.1:4000 ] || fail "The port is open to the network"
[ "$(docker compose exec -T dashboard id -u)" = "$(id -u)" ] || fail "It runs as the wrong user"
if docker compose exec -T dashboard touch /app/x 2> /dev/null; then fail "The container can change its own files"; fi
if docker run --rm --entrypoint sh portfolio-dashboard -c 'find / -name "*.pem" -path "*app*" -o -name settings.env 2>/dev/null | grep .'; then
  fail "Settings or keys ended up in the image"
fi
docker compose logs
docker image inspect portfolio-dashboard --format 'Image size: {{.Size}} bytes'
docker compose down
rm -f github-key.pem settings.env .env cookies
echo "The container works and is locked"
