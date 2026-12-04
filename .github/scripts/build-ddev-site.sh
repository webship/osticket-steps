#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's osTicket plugin builds one: osTicket
# v1.18.5 from its code at the commit pinned below (its tag fetched, checked to be that commit), put in place by
# osTicket's own deploy (manage.php deploy --setup), on a php project (Apache, PHP 8.4) and MariaDB 11.4, installed by
# osTicket's own installer from an answers file only the owner reads (removed after), then the agents and the client
# of the suite and the sample tickets the features read, and osTicket's cron once (its search index). It is what CI
# runs; on a machine with Docker and DDEV it makes the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../osticket-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: remove the tickets a run left ("Webship test …") with osTicket's own removal
#
# The site answers at https://osticketsteps.ddev.site (the staff panel at /scp/), the address cucumber.js opens by
# default.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../osticket-site}"
NAME=osticketsteps
URL="https://${NAME}.ddev.site"
RELEASE=v1.18.5
COMMIT=c0cb19a46003b4891ee56e54bb01b0ae83a2938d
FILES=osticket
PASSWORD='dD.123123ddd'

# The site script, with osTicket's own code in the web container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec "cd /var/www/html/web && php /var/www/html/${FILES}/osticket-site.php $1 /var/www/html/web" )
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  echo '{}' | site counts | tr -d '\r' | grep '^{' | python3 -c 'import json, sys; [print("%s: %s" % kv) for kv in sorted(json.load(sys.stdin).items())]'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  echo '{}' | site tidy
  exit 0
fi

mkdir -p "${SITE_DIR}/${FILES}" "${SITE_DIR}/web" "${SITE_DIR}/.ddev"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

echo "Fetching osTicket ${RELEASE} (${COMMIT:0:12})."
mkdir -p osticket-source
( cd osticket-source && { [ -d .git ] || { git init -q && git remote add origin https://github.com/osTicket/osTicket.git ; } ; } \
  && for i in 1 2 3 4 5 ; do timeout 300 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 fetch -q --depth 1 origin tag "${RELEASE}" && break ; [ "${i}" = 5 ] && exit 1 ; sleep 5 ; done \
  && git -c advice.detachedHead=false checkout -q "${RELEASE}" && test "$(git rev-parse HEAD)" = "${COMMIT}" )

ddev config --project-type=php --project-name="${NAME}" --docroot=web --php-version=8.4 --webserver-type=apache-fpm --database=mariadb:11.4 < /dev/null
cp "${PACK}/site/osticket-site.php" "${PACK}/site/osticket-install.php" "${FILES}/"

echo "Starting the project."
ddev start -y < /dev/null

echo "Deploying osTicket with its own manage.php deploy."
ddev exec "cd /var/www/html/osticket-source && GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*' php manage.php deploy --setup /var/www/html/web" < /dev/null > /dev/null
grep -q "define('THIS_VERSION', '${RELEASE}')" web/bootstrap.php
cp web/include/ost-sampleconfig.php web/include/ost-config.php && chmod 0666 web/include/ost-config.php

echo "Running osTicket's own installer."
( umask 077 && python3 - "${URL}/" "${PASSWORD}" > "${FILES}/answers.json" <<'PYEOF'
import json, sys
print(json.dumps({"name": "Webship helpdesk", "helpdesk_url": sys.argv[1], "email": "support@example.com", "fname": "Webmaster",
  "lname": "Workspace", "admin_email": "webmaster@example.com", "username": "webmaster", "passwd": sys.argv[2], "prefix": "ost_",
  "dbhost": "db", "dbname": "db", "dbuser": "db", "dbpass": "db", "timezone": "UTC", "lang_id": "en_US"}))
PYEOF
)
status=0
out="$(ddev exec "php /var/www/html/${FILES}/osticket-install.php /var/www/html/web /var/www/html/${FILES}/answers.json" < /dev/null 2>&1)" || status=$?
rm -f "${FILES}/answers.json"
out="$(printf '%s\n' "${out}" | tr -d '\r' | sed -e 's/\x1b\[[0-9;]*[A-Za-z]//g')"
if ! printf '%s\n' "${out}" | grep -q "osTicket ${RELEASE} is installed\.\s*$" ; then
  echo "osTicket's installer did not complete:" ; printf '%s\n' "${out}" | grep -v -i passw | tail -n 12
  exit 1
fi
rm -rf web/setup
chmod 0644 web/include/ost-config.php
echo '{}' | site configure

# The agents and the client of the suite, the sample tickets, osTicket's cron (its search index).
python3 - "${PASSWORD}" <<'PYEOF' | site accounts
import json, sys
accounts = [{"login": r, "email": f"{r}@example.com", "password": sys.argv[1], "first": r.capitalize(), "last": "Test", "role": r}
            for r in ["owner", "developer", "viewer", "requester"]]
print(json.dumps({"department": "Support", "other_department": "Maintenance", "private_department": "Sales", "accounts": accounts}))
PYEOF
site sample < "${PACK}/site/sample.json"
ddev exec "cd /var/www/html/web && php api/cron.php" < /dev/null > /dev/null 2>&1 || true
echo '{}' | site list

echo "The site: ${URL}"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=${URL}" >> "${GITHUB_ENV}"
exit 0
