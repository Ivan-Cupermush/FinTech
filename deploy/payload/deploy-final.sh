set -euo pipefail
version=$1
[[ "$version" =~ ^[0-9a-f]{7,40}$ ]]
release="/opt/offix/releases/$version"
previous=$(readlink -f /opt/offix/current)
[[ "$previous" == /opt/offix/releases/* ]]
test "$release" != "$previous"
test ! -e "$release"
export PATH=/opt/offix-runtime/current/bin:$PATH
install -d "$release"
tar -xzf /tmp/offix-uk-final-release.tgz -C "$release"
cd "$release"
test "$(cat server/dist/VERSION | tr -d '\r\n')" = "$version"
npm ci --omit=dev -w server --no-audit --no-fund >/tmp/offix-final-npm.log 2>&1 || { tail -15 /tmp/offix-final-npm.log; exit 1; }
npm run kusok:build >/tmp/offix-final-kusok.log 2>&1 || { tail -15 /tmp/offix-final-kusok.log; exit 1; }
backup="/var/backups/offix-before-$version"
install -d -m 700 "$backup"
rollback() {
  ln -sfn "$previous" /opt/offix/current
  systemctl restart offix-sandbox
}
trap rollback ERR
systemctl stop offix-sandbox
tar -czf "$backup/data.tgz" -C /var/lib offix
chmod 600 "$backup/data.tgz"
ln -sfn "$release" /opt/offix/current
systemctl start offix-sandbox
for i in $(seq 1 50); do
  if curl -fsS --max-time 2 http://127.0.0.1:4000/health 2>/dev/null | python3 -c 'import json,sys;r=json.load(sys.stdin);assert r["ok"] and r["version"]==sys.argv[1] and r["migration"]=="0017_password_setup.sql"' "$version" 2>/dev/null; then
    trap - ERR
    curl -fsS http://127.0.0.1:4000/health
    printf '\n'
    exit 0
  fi
  sleep 2
done
rollback
exit 1
