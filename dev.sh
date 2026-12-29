#!/usr/bin/env bash
# Local environment. Works with the bash that ships with macOS.
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo "Error: $*" >&2; exit 1; }

sql() { # sql <database> [sqlcmd options]; reads a script from standard input unless -Q is given
  local db=$1; shift
  if [ "${1:-}" = "-Q" ]; then
    docker compose exec -T sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d "$db" "$@" </dev/null
  else
    # Read from a file inside the container: a script on standard input would not stop at the first error.
    docker compose exec -T sql bash -c 'f=$(mktemp) && cat >"$f" && /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -d "$0" -i "$f"; r=$?; rm -f "$f"; exit $r' "$db"
  fi
}

check_docker() {
  command -v docker >/dev/null || fail "Docker is not installed. Install Colima (brew install colima docker docker-compose) or Docker Desktop."
  docker info >/dev/null 2>&1 || fail "Docker is not running. With Colima: colima start --cpu 4 --memory 6"
  docker compose version >/dev/null 2>&1 || fail "Docker Compose is missing. With Homebrew: brew install docker-compose && mkdir -p ~/.docker/cli-plugins && ln -sfn \"\$(brew --prefix)/opt/docker-compose/bin/docker-compose\" ~/.docker/cli-plugins/docker-compose"
  docker buildx version >/dev/null 2>&1 || fail "Docker Buildx is missing. With Homebrew: brew install docker-buildx && ln -sfn \"\$(brew --prefix)/opt/docker-buildx/bin/docker-buildx\" ~/.docker/cli-plugins/docker-buildx"
  local mem; mem=$(docker info --format '{{.MemTotal}}')
  [ "$mem" -ge 4000000000 ] || fail "Docker has less than 4 GB of memory. With Colima: colima stop, then colima start --cpu 4 --memory 6"
}

value() { grep "^$1=" .env | head -1 | cut -d= -f2-; }

make_env() { # keeps every value that is already there
  local line name value new
  [ -f .env ] || { (umask 077; : >.env); echo "Created .env with random passwords."; }
  while IFS= read -r line; do
    case "$line" in ''|'#'*) continue ;; esac
    name=${line%%=*}; new=${line#*=}
    if ! grep -q "^$name=" .env; then
      [ -n "$new" ] || new="Qb1-$(openssl rand -hex 24)"
      echo "$name=$new" >>.env
    fi
  done <.env.example
}

make_users() { # one database user for each service, with only the rights of its role
  local pair name role password
  { # Users of services that no longer exist
    echo "DROP USER IF EXISTS [billing_api]; DROP USER IF EXISTS [sync_worker];"; echo "GO"
    for pair in billing_app:DB_BILLING_APP sap_sync:DB_SAP_SYNC sap_gateway:DB_SAP_GATEWAY workflow_worker:DB_WORKFLOW_WORKER monitor:DB_MONITOR agent_host:DB_AGENT_HOST; do
      name=${pair%%:*}; role="svc_$name"; password=$(value "${pair#*:}")
      echo "IF USER_ID('$name') IS NULL CREATE USER [$name] WITH PASSWORD = '$password'; ELSE ALTER USER [$name] WITH PASSWORD = '$password';"
      echo "GO"
      echo "ALTER ROLE [$role] ADD MEMBER [$name];"
      echo "GO"
    done; } | sql billing
}

apply_all() { # apply_all <database>
  local db=$1 f sum old
  sql "$db" -Q "IF OBJECT_ID('dbo.SchemaVersion') IS NULL CREATE TABLE dbo.SchemaVersion (FileName nvarchar(200) NOT NULL PRIMARY KEY, Checksum char(64) NOT NULL, AppliedAt datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME());" >/dev/null
  for f in db/migrations/*.sql db/seed/*.sql; do
    sum=$(openssl dgst -sha256 <"$f" | awk '{print $NF}')
    old=$(sql "$db" -Q "SET NOCOUNT ON; SELECT Checksum FROM dbo.SchemaVersion WHERE FileName = '$f';" | tr -d '[:space:]')
    if [ -n "$old" ]; then
      [ "$old" = "$sum" ] || fail "$f was changed after it was applied. Add a new file instead."
      continue
    fi
    echo "  $f"
    # One transaction for each file, so a failed file leaves nothing behind.
    { printf 'SET XACT_ABORT ON;\nBEGIN TRANSACTION;\nGO\n'
      cat "$f"
      printf "\nGO\nINSERT dbo.SchemaVersion (FileName, Checksum) VALUES ('%s', '%s');\nCOMMIT;\nGO\n" "$f" "$sum"; } | sql "$db"
  done
}

create_db() { # after a restart the server accepts sign-ins before its databases are open, so try until this one opens
  local i out=""
  for i in $(seq 1 20); do
    sql "$1" -Q "SELECT 1" >/dev/null 2>&1 && return
    out=$(sql master -Q "IF DB_ID('$1') IS NULL CREATE DATABASE [$1];" 2>&1) || true
    sql "$1" -Q "SELECT 1" >/dev/null 2>&1 && return
    sleep 3
  done
  fail "The database $1 does not open. $out"
}

login_ok() { sql master -Q "SELECT 1" >/dev/null 2>&1; }

save_logs() { # everything needed to find the cause, without the password
  { echo "== container"; docker compose ps -a
    echo "== docker"; docker version --format 'client {{.Client.Version}}, server {{.Server.Version}}, {{.Server.Arch}}'
    docker info --format 'memory {{.MemTotal}}, cpus {{.NCPU}}, kernel {{.KernelVersion}}'
    echo "== image"; docker image inspect mcr.microsoft.com/mssql/azure-sql-db-server:latest --format '{{.Id}} {{.Architecture}} {{.Created}} user {{.Config.User}} env {{.Config.Env}} entry {{.Config.Entrypoint}} cmd {{.Config.Cmd}} health {{.Config.Healthcheck}}'
    echo "== sign-in"; sql master -Q "SELECT 1"
    echo "== log"; docker compose logs --no-color sql; } >sql.log 2>&1 || true
}

wait_for_sql() { # returns 1 when there is no sign-in after 2 minutes or the container has stopped
  local i
  for i in $(seq 1 40); do
    login_ok && return 0
    [ -n "$(docker compose ps -q --status running sql)" ] || return 1
    printf '.'; sleep 3
  done
  return 1
}

up() {
  check_docker; make_env
  docker compose up -d sql
  printf 'Waiting for the database'
  if ! wait_for_sql; then
    # The first start of the preview image can fail while it sets the sa password.
    save_logs; cp sql.log sql-first.log
    printf ' starting it once more'
    docker compose restart sql >/dev/null 2>&1
    wait_for_sql || { echo; save_logs; fail "The database did not start. Details are in sql-first.log and sql.log. Next: ./dev.sh doctor"; }
  fi
  echo; create_db billing; apply_all billing; make_users
  echo "Building and starting the services. The first time takes several minutes."
  docker compose --progress plain build >build.log 2>&1 || { echo; tail -n 25 build.log; fail "The build failed. Everything is in build.log"; }
  docker compose up -d --remove-orphans --wait --wait-timeout 240 || { docker compose ps -a; fail "Not everything started. Look at: docker compose logs <service>"; }
  echo "Ready: http://localhost:$(value WEB_PORT)"
}

doctor() { # starts the image as in Microsoft's guide, without our volume, to see whose fault it is
  check_docker; make_env
  local name=quillmere-doctor i ok=no
  docker compose stop sql >/dev/null 2>&1 || true
  docker rm -f "$name" >/dev/null 2>&1 || true
  MSSQL_SA_PASSWORD=$(grep '^MSSQL_SA_PASSWORD=' .env | cut -d= -f2-); export MSSQL_SA_PASSWORD
  SQLCMDPASSWORD=$MSSQL_SA_PASSWORD; export SQLCMDPASSWORD
  docker run -d --name "$name" --memory 2g --cpus 2 -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD -e SQLCMDPASSWORD mcr.microsoft.com/mssql/azure-sql-db-server:latest >/dev/null
  printf 'Testing the image on its own'
  for i in $(seq 1 40); do
    if docker exec "$name" /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -l 5 -Q "SELECT 1" >/dev/null 2>&1; then ok=yes; break; fi
    printf '.'; sleep 3
  done
  echo
  { echo "sign-in works: $ok"; docker ps -a --filter "name=$name"
    docker exec "$name" /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -l 5 -Q "SELECT 1"
    docker logs "$name"; } >doctor.log 2>&1 || true
  docker rm -f "$name" >/dev/null 2>&1 || true
  echo "Image on its own: sign-in works = $ok. Details are in doctor.log"
}

run_tests() { # in a new database each time, so your own data is not touched
  check_docker
  login_ok || fail "The database is not running. Start it with ./dev.sh up"
  sql master -Q "DROP DATABASE IF EXISTS billing_test;"
  create_db billing_test; apply_all billing_test
  local f
  for f in db/tests/*.sql; do echo "$f"; sql billing_test <"$f" || fail "Test failed: $f"; done
  sql master -Q "DROP DATABASE billing_test;"
  echo "All database tests passed."
}

e2e() { # the whole flow through the real screens, against the running services
  [ -f .env ] || fail "Start everything first with ./dev.sh up"
  command -v node >/dev/null || fail "Node.js is not installed."
  local web sap; web="http://localhost:$(value WEB_PORT)"; sap="http://localhost:$(value SAP_PORT)"
  # One step checks the message for a model that is away. It can only run where there is no model, as in the pipeline.
  local models; models=$(curl -fsS --max-time 5 "$(value AI_BASE_URL)/models" 2>/dev/null || true)
  if [[ "$models" == *"\"$(value AI_MODEL)\""* ]]; then export HAS_MODEL=1; echo "The AI model is running, so the step for a model that is away is left out."; fi
  (cd tests/e2e && npm ci --silent && npx playwright install chromium && WEB_URL=$web SAP_URL=$sap npx playwright test "${1:-flow}")
}

entra() { # the same services with company sign-in, against a stand-in for Entra ID. ./dev.sh up brings the test users back
  export COMPOSE_FILE=compose.yaml:compose.entra.yaml
  up; e2e entra
}

evaluate() { # measures the search and the answers of the assistant
  [ -f .env ] || fail "Start everything first with ./dev.sh up"
  command -v node >/dev/null || fail "Node.js is not installed."
  WEB_URL="http://localhost:$(value WEB_PORT)" node tests/evaluation/run.mjs
}

model() {
  local name url
  make_env; name=$(value AI_MODEL); url=$(value AI_BASE_URL)
  command -v ollama >/dev/null || fail "Ollama is not installed. See https://ollama.com/download"
  curl -fsS "$url/models" >/dev/null 2>&1 || fail "Ollama is not running. Open the Ollama app or run: ollama serve"
  local each; for each in "$name" "$(value AI_EMBEDDING_MODEL)"; do ollama show "$each" >/dev/null 2>&1 || ollama pull "$each"; done
  curl -fsS --max-time 180 "$url/chat/completions" -H 'Content-Type: application/json' \
    -d "{\"model\":\"$name\",\"max_tokens\":20,\"messages\":[{\"role\":\"user\",\"content\":\"Reply with the word ready.\"}]}" >/dev/null || fail "The model did not answer."
  echo "The model $name answers."
}

case "${1:-}" in
  up) up ;;
  test) run_tests ;;
  e2e) e2e ;;
  entra) entra ;;
  evaluate) evaluate ;;
  model) model ;;
  doctor) doctor ;;
  down) docker compose down ;;
  reset) docker compose down --volumes; echo "All local data is deleted. Start again with ./dev.sh up" ;;
  *) echo "Usage: ./dev.sh up | test | e2e | entra | evaluate | model | doctor | down | reset"; exit 1 ;;
esac
