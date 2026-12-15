#!/usr/bin/env bash
# Shared helpers for server deploy scripts.
# shellcheck shell=bash

upsert_env() {
  local file="$1"
  local key="$2"
  local value="$3"
  touch "$file"
  if grep -q "^${key}=" "$file" 2>/dev/null; then
    sed -i.bak "s|^${key}=.*|${key}=${value}|" "$file"
    rm -f "${file}.bak"
  else
    printf '%s=%s\n' "$key" "$value" >>"$file"
  fi
}

retry_cmd() {
  local attempts="${1:-5}"
  local delay="${2:-8}"
  shift 2
  local n=1
  local wait="$delay"
  until "$@"; do
    if ((n >= attempts)); then
      echo "FAILED after ${attempts} attempts: $*" >&2
      return 1
    fi
    echo "Retry ${n}/${attempts} in ${wait}s: $*" >&2
    sleep "$wait"
    wait=$((wait * 2))
    if ((wait > 60)); then
      wait=60
    fi
    n=$((n + 1))
  done
}

compose_pull() {
  retry_cmd 5 8 docker compose pull "$@"
}

wait_for_health() {
  local url="${1:-http://127.0.0.1:18080/health/}"
  local attempts="${2:-15}"
  local i
  for i in $(seq 1 "$attempts"); do
    if curl -fsS "$url" >/dev/null; then
      echo "Health check OK ($url)"
      return 0
    fi
    echo "Waiting for health... ($i/$attempts)"
    sleep 10
  done
  echo "Health check failed: $url" >&2
  return 1
}

warmup_sandbox() {
  # entrypoint is already /bin/true; --no-deps avoids pulling up Kafka/DB for a no-op.
  retry_cmd 3 5 docker compose run --rm --no-deps code-check-sandbox
}

# Пишет значение как есть. Нужно для строки подключения: в ней бывают
# символы, которые ломают sed в upsert_env. Само значение в лог не попадает.
upsert_env_literal() {
  local file="$1"
  local key="$2"
  local value="$3"
  local tmp
  [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || return 1
  touch "$file"
  tmp="$(mktemp "${file}.XXXXXX")"
  KEY="$key" VALUE="$value" awk '
    BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VALUE"]; found = 0 }
    index($0, k "=") == 1 { print k "=" v; found = 1; next }
    { print }
    END { if (found == 0) print k "=" v }
  ' "$file" >"$tmp"
  mv "$tmp" "$file"
}

# Третий аргумент — имя переменной, куда положить значение.
# Без него значение уходит в stdout (только в пайп, не в лог).
read_env_file_value() {
  local file="$1"
  local key="$2"
  local _outvar="${3:-}"
  local line="" val=""
  [[ -f "$file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    line="${line#"${line%%[![:space:]]*}"}"
    [[ -z "$line" || "${line:0:1}" == "#" ]] && continue
    if [[ "$line" == export\ * ]]; then
      line="${line#export }"
      line="${line#"${line%%[![:space:]]*}"}"
    fi
    [[ "$line" == "$key="* ]] || continue
    val="${line#"${key}="}"
    val="${val%$'\r'}"
    if [[ ${#val} -ge 2 && "$val" == \"*\" && "$val" == *\" ]]; then
      val="${val:1:${#val}-2}"
    elif [[ ${#val} -ge 2 && "$val" == \'*\' && "$val" == *\' ]]; then
      val="${val:1:${#val}-2}"
    fi
    break
  done <"$file"
  [[ -n "$val" ]] || return 1
  if [[ -n "$_outvar" ]]; then
    printf -v "$_outvar" '%s' "$val"
  else
    printf '%s' "$val"
  fi
}

ice_source_present() {
  local ice_file="${ICE_ENV_FILE:-/opt/pivovarov-ice/deploy/.env.prod}"
  local app="${ICE_APP_CONTAINER:-pivovarov-ice-app-1}"
  if [[ -f "$ice_file" ]]; then
    return 0
  fi
  if docker inspect -f '{{.State.Running}}' "$app" 2>/dev/null | grep -qx 'true'; then
    return 0
  fi
  return 1
}

_ice_new_password() {
  local pw=""
  if command -v od >/dev/null 2>&1; then
    pw="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
  elif command -v openssl >/dev/null 2>&1; then
    pw="$(openssl rand -hex 24)"
  fi
  printf '%s' "$pw"
}

# db и port — имена переменных вызывающего кода.
ice_parse_db_port() {
  local source="$1"
  local -n _dbref="$2"
  local -n _portref="$3"
  local rest="" after="" hostport="" path="" parsed_port=""
  rest="${source#*://}"
  if [[ "$rest" == "$source" || "$rest" != *@* ]]; then
    return 1
  fi
  after="${rest#*@}"
  hostport="${after%%/*}"
  path="${after#*/}"
  path="${path%%\?*}"
  if [[ -z "$path" || "$path" == "$after" ]]; then
    return 1
  fi
  if [[ "$hostport" == *:* ]]; then
    parsed_port="${hostport##*:}"
  else
    parsed_port="5432"
  fi
  [[ "$parsed_port" =~ ^[0-9]+$ ]] || return 1
  [[ "$path" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || return 1
  _dbref="$path"
  _portref="$parsed_port"
}

ice_rewrite_host() {
  local source="$1"
  local -n _rewritten="$2"
  local rest="" userpass="" after="" hostport="" path="" parsed_port=""
  rest="${source#*://}"
  [[ "$rest" == *@* ]] || return 1
  userpass="${rest%%@*}"
  after="${rest#*@}"
  [[ "$after" == */* ]] || return 1
  hostport="${after%%/*}"
  path="${after#*/}"
  path="${path%%\?*}"
  if [[ "$hostport" != *:* ]]; then
    hostport="${hostport}:5432"
  fi
  parsed_port="${hostport##*:}"
  [[ "$parsed_port" =~ ^[0-9]+$ ]] || return 1
  # Хост оставляем как у бота. Новое имя в сети академии Postgres не слушает.
  _rewritten="postgresql://${userpass}@${hostport}/${path}"
}

_ice_host_from_url() {
  local source="$1"
  local -n _hostref="$2"
  local rest="" after="" hostport=""
  rest="${source#*://}"
  [[ "$rest" == *@* ]] || return 1
  after="${rest#*@}"
  hostport="${after%%/*}"
  hostport="${hostport%%\?*}"
  if [[ "$hostport" == *:* ]]; then
    _hostref="${hostport%%:*}"
  else
    _hostref="$hostport"
  fi
  [[ "$_hostref" =~ ^[A-Za-z0-9._-]+$ ]] || return 1
}

_ice_container_name() {
  local cid="$1"
  local name=""
  name="$(docker inspect -f '{{.Name}}' "$cid" 2>/dev/null || true)"
  name="${name#/}"
  [[ -n "$name" ]] || return 1
  printf '%s' "$name"
}

_ice_has_alias() {
  local cid="$1"
  local host="$2"
  local aliases=""
  [[ -n "$host" ]] || return 1
  aliases="$(
    docker inspect \
      -f '{{range $n, $c := .NetworkSettings.Networks}}{{range $c.Aliases}}{{println .}}{{end}}{{end}}' \
      "$cid" 2>/dev/null || true
  )"
  printf '%s\n' "$aliases" | grep -Fxq "$host"
}

find_ice_postgres() {
  local app="$1"
  local want_host="${2:-}"
  local override="${ICE_POSTGRES_CONTAINER:-}"
  local app_nets="" cid="" image="" name="" nets="" n="" named=""
  if [[ -n "$override" ]]; then
    printf '%s' "$override"
    return 0
  fi
  if docker inspect "$app" >/dev/null 2>&1; then
    app_nets="$(
      docker inspect \
        -f '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' \
        "$app" 2>/dev/null || true
    )"
  fi
  if [[ -n "$want_host" ]]; then
    while IFS= read -r cid; do
      [[ -z "$cid" ]] && continue
      if _ice_has_alias "$cid" "$want_host"; then
        _ice_container_name "$cid" && return 0
      fi
    done < <(docker ps -q 2>/dev/null || true)
  fi
  while IFS= read -r cid; do
    [[ -z "$cid" ]] && continue
    image="$(docker inspect -f '{{.Config.Image}}' "$cid" 2>/dev/null || true)"
    name="$(_ice_container_name "$cid" || true)"
    case "$image" in
      *postgres*|*postgresql*|*pgvector*|*timescale*|*postgis*) ;;
      *)
        case "$name" in
          *postgres*|*postgresql*) ;;
          *) continue ;;
        esac
        ;;
    esac
    case "$name" in
      bervinov-academy*|bervinov_academy*) continue ;;
    esac
    if [[ -n "$app_nets" ]]; then
      nets="$(
        docker inspect \
          -f '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' \
          "$cid" 2>/dev/null || true
      )"
      while IFS= read -r n; do
        [[ -z "$n" ]] && continue
        if printf '%s\n' "$nets" | grep -Fxq "$n"; then
          printf '%s' "$name"
          return 0
        fi
      done <<<"$app_nets"
    fi
    if [[ -z "$named" && "$name" == *pivovarov-ice* ]]; then
      named="$name"
    fi
  done < <(docker ps -q 2>/dev/null || true)
  if [[ -n "$named" ]]; then
    printf '%s' "$named"
    return 0
  fi
  return 1
}

_ice_psql_bin() {
  local pg="$1"
  local bin=""
  for bin in psql /usr/bin/psql /usr/local/bin/psql /opt/bitnami/postgresql/bin/psql; do
    if docker exec "$pg" "$bin" --version >/dev/null 2>&1; then
      printf '%s' "$bin"
      return 0
    fi
  done
  return 1
}

# Печатает короткую причину без пароля и без строки подключения.
_ice_safe_reason() {
  local errfile="$1"
  local secret="$2"
  local line=""
  line="$(grep -E '^(ERROR|FATAL|psql:|docker:)' "$errfile" 2>/dev/null | head -n 1 || true)"
  line="${line//$'\r'/}"
  if [[ "$line" == *'user "'* || "$line" == *'password authentication'* || "$line" == *[0-9]*.[0-9]* ]]; then
    echo "role setup failed: authentication failed"
    return 0
  fi
  if [[ -z "$line" || "$line" == *"://"* || "$line" == *"@"* || ${#line} -gt 160 ]]; then
    echo "role setup failed"
    return 0
  fi
  if [[ -n "$secret" && "$line" == *"$secret"* ]]; then
    echo "role setup failed"
    return 0
  fi
  echo "role setup failed: ${line}"
}

# Пароль берётся внутри контейнера и в команду на хосте не попадает.
# Сначала 127.0.0.1: сокет часто лежит не в /tmp, а клиент без -h
# уходит на имя сервиса и получает отказ.
_ice_run_psql() {
  local pg="$1"
  local bin="$2"
  local db="$3"
  local user="$4"
  local sql="$5"
  local out="$6"
  local err="$7"
  local socket=""
  if docker exec \
    -e PGHOST= -e PGHOSTADDR= \
    -i "$pg" \
    sh -c 'PW="${POSTGRES_PASSWORD:-${POSTGRESQL_PASSWORD:-}}"; export PGPASSWORD="$PW"; exec "$1" -h 127.0.0.1 -q -v ON_ERROR_STOP=1 -U "$2" -d "$3"' \
    sh "$bin" "$user" "$db" \
    <"$sql" >"$out" 2>"$err"; then
    return 0
  fi
  for socket in /var/run/postgresql /tmp; do
    if docker exec \
      -e PGHOST= -e PGHOSTADDR= -e PGPASSWORD= \
      -i "$pg" \
      "$bin" -h "$socket" -q -v ON_ERROR_STOP=1 -U "$user" -d "$db" \
      <"$sql" >"$out" 2>"$err"; then
      return 0
    fi
    if docker exec \
      -e PGHOST= -e PGHOSTADDR= \
      -i "$pg" \
      sh -c 'PW="${POSTGRES_PASSWORD:-${POSTGRESQL_PASSWORD:-}}"; PGPASSWORD="$PW" exec "$1" -h "$2" -q -v ON_ERROR_STOP=1 -U "$3" -d "$4"' \
      sh "$bin" "$socket" "$user" "$db" \
      <"$sql" >"$out" 2>"$err"; then
      return 0
    fi
  done
  return 1
}

# Создаёт учётку только для академии. Пароль бота не меняет.
# Пароль уходит в psql через файл 600 и из вывода стирается.
_ice_ensure_role() {
  local pg="$1"
  local db="$2"
  local pw="$3"
  local alt_user="${4:-}"
  local sql="" out="" err="" bin="" name="" tried=""
  [[ "$pw" =~ ^[0-9a-f]{48}$ ]] || return 1
  [[ "$db" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || return 1
  bin="$(_ice_psql_bin "$pg" || true)"
  if [[ -z "$bin" ]]; then
    echo "ice bridge: role setup failed: psql not found" >&2
    return 1
  fi
  sql="$(mktemp)"
  out="$(mktemp)"
  err="$(mktemp)"
  chmod 600 "$sql" "$out" "$err"
  {
    printf '%s\n' '\o /dev/null'
    printf "SELECT set_config('academy.ice_password', '%s', false);\n" "$pw"
    printf '%s\n' "SELECT set_config('academy.ice_reset', 'on', false);"
    printf '%s\n' '\o'
    cat <<'SQL'
DO $body$
DECLARE
  sch text;
  rel text;
  pwd text;
BEGIN
  pwd := current_setting('academy.ice_password');
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'academy_ice') THEN
    EXECUTE format('CREATE ROLE academy_ice LOGIN PASSWORD %L', pwd);
  ELSE
    EXECUTE format('ALTER ROLE academy_ice WITH LOGIN PASSWORD %L', pwd);
  END IF;

  SELECT n.nspname INTO sch
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relname = 'tutors'
    AND c.relkind = 'r'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  ORDER BY (n.nspname = 'public') DESC
  LIMIT 1;

  IF sch IS NULL THEN
    RAISE EXCEPTION 'tutors table not found';
  END IF;

  EXECUTE format('GRANT CONNECT ON DATABASE %I TO academy_ice', current_database());
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO academy_ice', sch);
  EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO academy_ice', sch);
  EXECUTE format(
    'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO academy_ice', sch
  );
  EXECUTE format('ALTER ROLE academy_ice SET search_path = %I, public', sch);

  EXECUTE format('GRANT INSERT (tg_id,first_name,last_name,username,role,allows_write_to_pm), UPDATE (allows_write_to_pm) ON %I.users TO academy_ice', sch);
  EXECUTE format('GRANT INSERT (user_id,display_name,first_name,last_name,status), UPDATE (status) ON %I.tutors TO academy_ice', sch);
  EXECUTE format('GRANT INSERT (user_id,tutor_id,display_name,status), UPDATE (status) ON %I.students TO academy_ice', sch);
  EXECUTE format('GRANT INSERT (student_id,label,duration_min,price_kop,is_active) ON %I.student_tariffs TO academy_ice', sch);

  FOREACH rel IN ARRAY ARRAY['payment_claims', 'ledger_entries']
  LOOP
    IF to_regclass(format('%I.%I', sch, rel)) IS NOT NULL THEN
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE ON TABLE %I.%I TO academy_ice',
        sch, rel
      );
    END IF;
  END LOOP;
END
$body$;
SQL
  } >"$sql"
  tried=" "
  for name in \
    "$(docker exec "$pg" printenv POSTGRES_USER 2>/dev/null || true)" \
    "$(docker exec "$pg" printenv POSTGRESQL_USERNAME 2>/dev/null || true)" \
    "$alt_user" \
    postgres; do
    name="${name//$'\r'/}"
    [[ "$name" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    [[ "$tried" == *" $name "* ]] && continue
    tried+="$name "
    if _ice_run_psql "$pg" "$bin" "$db" "$name" "$sql" "$out" "$err"; then
      rm -f "$sql" "$out" "$err"
      return 0
    fi
  done
  echo "ice bridge: $(_ice_safe_reason "$err" "$pw")" >&2
  rm -f "$sql" "$out" "$err"
  return 1
}

_ice_prepare_dedicated_url() {
  local env_file="$1"
  local db="$2"
  local port="$3"
  local -n _urlref="$4"
  local app="" pg="" existing="" pw="" db_user="" rest="" userpass="" host=""
  app="${ICE_APP_CONTAINER:-pivovarov-ice-app-1}"
  _ice_host_from_url "${raw:-}" host || return 1
  pg="$(find_ice_postgres "$app" "$host")" || return 1
  # Имя берём из уже прочитанного адреса, в лог его не пишем.
  rest="${raw:-}"
  rest="${rest#*://}"
  userpass="${rest%%@*}"
  db_user="${userpass%%:*}"
  existing=""
  read_env_file_value "$env_file" ICE_DATABASE_URL existing || true
  pw=""
  if [[ "$existing" == postgresql://academy_ice:*@"${host}":"${port}"/"${db}" || "$existing" == postgresql://academy_ice:*@ice-postgres:"${port}"/"${db}" ]]; then
    pw="${existing#postgresql://academy_ice:}"
    pw="${pw%%@*}"
  fi
  if [[ ! "$pw" =~ ^[0-9a-f]{48}$ ]]; then
    pw="$(_ice_new_password)"
  fi
  [[ "$pw" =~ ^[0-9a-f]{48}$ ]] || return 1
  _ice_ensure_role "$pg" "$db" "$pw" "$db_user" || return 1
  _urlref="postgresql://academy_ice:${pw}@${host}:${port}/${db}"
}

_wire_ice_env_impl() {
  local env_file="${1:-.env}"
  local ice_file="${ICE_ENV_FILE:-/opt/pivovarov-ice/deploy/.env.prod}"
  local app="${ICE_APP_CONTAINER:-pivovarov-ice-app-1}"
  local raw="" db="" port="" url="" bot=""
  if ! ice_source_present; then
    echo "ice bridge: source not found, skipped"
    return 0
  fi
  if [[ -f "$ice_file" ]]; then
    read_env_file_value "$ice_file" DATABASE_URL raw || true
  fi
  if [[ -z "$raw" ]]; then
    raw="$(docker exec "$app" printenv DATABASE_URL 2>/dev/null || true)"
  fi
  if [[ -z "$raw" ]]; then
    echo "ice bridge: database url missing in ice env" >&2
    return 1
  fi
  if ! ice_parse_db_port "$raw" db port; then
    echo "ice bridge: could not parse ice database target" >&2
    return 1
  fi
  url=""
  if _ice_prepare_dedicated_url "$env_file" "$db" "$port" url; then
    echo "ice bridge: dedicated database role ready"
  else
    echo "ice bridge: dedicated role unavailable, rewriting host only" >&2
    if ! ice_rewrite_host "$raw" url; then
      echo "ice bridge: could not build database url" >&2
      return 1
    fi
  fi
  upsert_env_literal "$env_file" ICE_DATABASE_URL "$url"
  bot=""
  read_env_file_value "$env_file" ICE_BOT_USERNAME bot || true
  if [[ -z "$bot" ]]; then
    upsert_env "$env_file" ICE_BOT_USERNAME pivovarovicebot
  fi
  echo "ice bridge: academy env updated"
}

wire_ice_env() {
  (
    set +x
    set -euo pipefail
    _wire_ice_env_impl "$@"
  )
}

detect_academy_network() {
  local name=""
  name="$(
    docker network ls --format '{{.Name}}' 2>/dev/null \
      | grep -E '^bervinov-academy_internal$' \
      | head -n 1 || true
  )"
  if [[ -z "$name" ]]; then
    name="$(
      docker network ls \
        --filter label=com.docker.compose.project=bervinov-academy \
        --filter label=com.docker.compose.network=internal \
        --format '{{.Name}}' 2>/dev/null \
        | head -n 1 || true
    )"
  fi
  [[ -n "$name" ]] || return 1
  printf '%s' "$name"
}

_ice_container_on_network() {
  local cid="$1"
  local net="$2"
  local already=""
  already="$(
    docker inspect \
      -f '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' \
      "$cid" 2>/dev/null || true
  )"
  printf '%s\n' "$already" | grep -Fxq "$net"
}

# Академия подключается к сети бота. Postgres уже слушает там своё имя.
# Подключать базу в сеть академии бесполезно: новый адрес она не слушает.
_attach_ice_network_impl() {
  local app="" cid="" nets="" net="" academy="" svc="" joined=""
  if ! ice_source_present; then
    echo "ice bridge: source not found, skip attach"
    return 0
  fi
  app="${ICE_APP_CONTAINER:-pivovarov-ice-app-1}"
  if ! docker inspect "$app" >/dev/null 2>&1; then
    echo "ice bridge: ice app container not found" >&2
    return 1
  fi
  academy="$(detect_academy_network 2>/dev/null || true)"
  nets="$(
    docker inspect \
      -f '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' \
      "$app" 2>/dev/null || true
  )"
  joined=0
  for svc in backend celery celery-beat; do
    cid="$(docker compose ps -q "$svc" 2>/dev/null | head -n 1 || true)"
    [[ -n "$cid" ]] || continue
    while IFS= read -r net; do
      [[ -z "$net" || "$net" == "$academy" ]] && continue
      if _ice_container_on_network "$cid" "$net"; then
        joined=1
        continue
      fi
      if docker network connect "$net" "$cid" >/dev/null 2>&1; then
        joined=1
      fi
    done <<<"$nets"
  done
  if [[ "$joined" -ne 1 ]]; then
    echo "ice bridge: could not join the bot network" >&2
    return 1
  fi
  echo "ice bridge: backend joined the bot network"
}

attach_ice_network() {
  (
    set +x
    set -euo pipefail
    _attach_ice_network_impl "$@"
  )
}

_verify_ice_bridge_impl() {
  local env_file="${1:-.env}"
  local attempts="${ICE_VERIFY_ATTEMPTS:-5}"
  local py="" err="" out="" i="" cid="" hint=""
  if ! read_env_file_value "$env_file" ICE_DATABASE_URL | grep -q '.'; then
    if ice_source_present; then
      echo "ice bridge: url missing" >&2
      return 1
    fi
    echo "ice bridge: not configured, skip verify"
    return 0
  fi
  py="$(mktemp)"
  err="$(mktemp)"
  chmod 600 "$py" "$err"
  cat >"$py" <<'PY'
import os
import socket
import sys
from urllib.parse import urlparse

raw = (os.environ.get("ICE_DATABASE_URL") or "").strip()
if not raw:
    print("ice-url-missing")
    sys.exit(1)
dsn = raw
for prefix in ("postgresql+asyncpg://", "postgres+asyncpg://"):
    if dsn.startswith(prefix):
        dsn = "postgresql://" + dsn[len(prefix) :]
        break
if dsn.startswith("postgres://"):
    dsn = "postgresql://" + dsn[len("postgres://") :]
try:
    host = urlparse(dsn).hostname or ""
    if not host:
        raise RuntimeError("no-host")
    socket.gethostbyname(host)
    import psycopg2

    conn = psycopg2.connect(dsn, connect_timeout=5)
    cur = conn.cursor()
    # Владелец таблицы тоже проходит: проверка не смотрит только явные GRANT.
    checks = (
        ("tutors", "SELECT"),
        ("users", "SELECT"),
        ("students", "SELECT"),
        ("lessons", "SELECT"),
        ("ledger_entries", "SELECT"),
        ("ledger_entries", "INSERT"),
        ("payment_claims", "SELECT"),
        ("payment_claims", "UPDATE"),
    )
    for table, priv in checks:
        cur.execute(
            "SELECT has_table_privilege(current_user, %s, %s)",
            (table, priv),
        )
        if not cur.fetchone()[0]:
            raise RuntimeError("grants")
    conn.close()
except Exception as exc:
    text = str(exc).lower()
    if "password authentication failed" in text or "authentication failed" in text:
        print("auth-failed")
    elif "could not translate host" in text or "name or service not known" in text:
        print("dns-failed")
    elif "timeout" in text:
        print("timeout")
    elif "connection refused" in text:
        print("refused")
    elif "ssl" in text:
        print("ssl-failed")
    else:
        print(type(exc).__name__)
    sys.exit(1)
print("ice-bridge-ok")
PY
  out=""
  for i in $(seq 1 "$attempts"); do
    cid="$(docker compose ps -q backend 2>/dev/null || true)"
    cid="${cid%%$'\n'*}"
    if [[ -z "$cid" ]]; then
      out="backend-not-running"
    else
      # docker exec не запускает entrypoint образа.
      # Флаг смены команды у compose exec на сервере не поддерживается.
      out="$(
        docker exec -i "$cid" python - <"$py" 2>"$err" || true
      )"
    fi
    out="${out//$'\r'/}"
    out="${out##*$'\n'}"
    if [[ "$out" == "ice-bridge-ok" ]]; then
      rm -f "$py" "$err"
      echo "ice bridge: database reachable"
      return 0
    fi
    if [[ "$i" != "$attempts" ]]; then
      sleep "${ICE_VERIFY_SLEEP:-3}"
    fi
  done
  hint=""
  if [[ -z "$out" && -s "$err" ]]; then
    hint="$(head -n 1 "$err" | tr -d '\r')"
    if [[ "$hint" == *"://"* || "$hint" == *"@"* || ${#hint} -gt 120 ]]; then
      hint="exec-failed"
    fi
  fi
  rm -f "$py" "$err"
  if [[ -n "$hint" && -z "$out" ]]; then
    out="$hint"
  fi
  if [[ "$out" == *"://"* || "$out" == *"@"* || ${#out} -gt 60 ]]; then
    echo "ice bridge: database not reachable" >&2
  else
    echo "ice bridge: database not reachable (${out:-no-output})" >&2
  fi
  return 1
}

verify_ice_bridge() {
  (
    set +x
    set -euo pipefail
    _verify_ice_bridge_impl "$@"
  )
}

# ci-deploy не пересоздаёт контейнер, если образ не изменился.
# Тогда процесс остаётся со старым окружением и связь не включается.
# nginx кэширует IP backend, поэтому после пересоздания его тоже перезапускаем.
reload_ice_backend() {
  (
    set +x
    set -euo pipefail
    env_file="${1:-.env}"
    expected=""
    actual=""
    if ! read_env_file_value "$env_file" ICE_DATABASE_URL | grep -q '.'; then
      echo "ice bridge: backend reload skipped"
      exit 0
    fi
    expected="$(
      read_env_file_value "$env_file" ICE_DATABASE_URL | sha256sum | awk '{print $1}'
    )"
    cid="$(docker compose ps -q backend 2>/dev/null || true)"
    cid="${cid%%$'\n'*}"
    actual=""
    if [[ -n "$cid" ]]; then
      actual="$(
        docker exec -i "$cid" python -c \
          'import hashlib,os; v=(os.environ.get("ICE_DATABASE_URL") or "").encode(); print(hashlib.sha256(v).hexdigest() if v else "")' \
          2>/dev/null || true
      )"
    fi
    actual="${actual//$'\r'/}"
    if [[ -n "$expected" && "$expected" == "$actual" ]]; then
      echo "ice bridge: backend already has the database url"
      exit 0
    fi
    docker compose up -d --force-recreate --no-deps backend
    docker compose restart nginx
    echo "ice bridge: backend recreated"
  )
}
