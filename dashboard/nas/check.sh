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
printf 'DASHBOARD_UID=%s\nDASHBOARD_GID=%s\n' "$(id -u)" "$(id -g)" > .env

cp settings.example settings.env
docker compose build

# Type a password as you would in a terminal
password='only used in this check'
output=$( (sleep 4; printf '%s\r' "$password"; sleep 2; printf '%s\r' "$password"; sleep 4) |
  script -qec 'docker compose run --rm dashboard node dist-server/main.mjs set-password' /dev/null | tr -d '\r')
if grep -q Warning <<< "$output"; then fail "A warning hides the password question"; fi
if grep -q "$password" <<< "$output"; then fail "The password was shown while typing"; fi
line=$(grep -o 'DASHBOARD_PASSWORD_HASH=scrypt.*' <<< "$output") || fail "set-password printed no setting"
printf '%s\nGITHUB_APP_ID=1\nGITHUB_INSTALLATION_ID=1\n' "$line" > settings.env
docker compose up -d --wait || fail "The container didn't start"

[ "$(status $url/login)" = 200 ] || fail "No sign-in page"
[ "$(status $url/)" = 303 ] || fail "The dashboard opened without signing in"
[ "$(status $url/api/content)" = 401 ] || fail "The API answered without signing in"
curl -s -o /dev/null -c cookies -H 'Sec-Fetch-Site: same-origin' --data-urlencode "password=$password" $url/login
[ "$(status -b cookies $url/)" = 200 ] || fail "Signing in didn't work"
[ "$(status -b cookies $url/preview.html)" = 200 ] || fail "The preview is missing"
docker compose up -d --wait --force-recreate || fail "The container didn't start again"
[ "$(status -b cookies $url/)" = 200 ] || fail "A new container forgot who was signed in"

[ "$(docker compose port dashboard 4000)" = 127.0.0.1:4000 ] || fail "The port is open to the network"
[ "$(docker compose exec -T dashboard id -u)" = "$(id -u)" ] || fail "It runs as the wrong user"
if docker compose exec -T dashboard touch /app/x 2> /dev/null; then fail "The container can change its own files"; fi
if docker run --rm --entrypoint sh portfolio-dashboard -c 'find / -name "*.pem" -path "*app*" -o -name settings.env 2>/dev/null | grep .'; then
  fail "Settings or keys ended up in the image"
fi

# Run the same program from a folder, and update it there without rebuilding
docker compose cp dashboard:/app/. app
echo one > app/version.txt
cat > folder.yaml <<'END'
services:
  dashboard:
    volumes: ["./app:/app:ro"]
END
export COMPOSE_FILE=compose.yaml:folder.yaml
docker compose up -d --wait || fail "It didn't start from a folder"
if docker compose exec -T dashboard touch /app/x 2> /dev/null; then fail "The container can change the folder"; fi
sed -i 's/<title>/<title>Updated /' app/dist/index.html
echo two > app/version.txt
for _ in $(seq 30); do
  curl -s -b cookies $url/ | grep -q '<title>Updated ' && break
  sleep 1
done
curl -s -b cookies $url/ | grep -q '<title>Updated ' || fail "It didn't pick up the new version"
docker compose logs | grep 'Version: two' || fail "The log doesn't name the new version"

docker compose logs
docker image inspect portfolio-dashboard --format 'Image size: {{.Size}} bytes'
docker compose down
rm -rf github-key.pem settings.env .env cookies folder.yaml app
echo "The container works and is locked"
