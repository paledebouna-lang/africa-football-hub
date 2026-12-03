#!/usr/bin/env bash
# Installateur guidé du site sur un VPS Ubuntu / Debian.
#
#   curl -fsSL https://raw.githubusercontent.com/paledebouna-lang/africa-football-hub/main/deploy/install.sh | sudo bash
#
# Il installe Docker, télécharge le site, pose quelques questions (les clés
# secrètes), écrit le fichier .env et démarre le site. Relançable : il met le
# site à jour sans reposer les questions si le .env existe déjà.
#
# Mode sans question (AFH_AUTO=1) : les réponses viennent de variables, par
# exemple   curl -fsSL <url> | AFH_AUTO=1 DB_ADDRESS='…' DB_PASSWORD='…' ADMIN_PASSWORD='…' bash
# (obligatoires : DB_ADDRESS, DB_PASSWORD, ADMIN_PASSWORD ; facultatives :
# DOMAIN, SERVICE_ROLE_KEY, API_FOOTBALL_KEY). Le .env est alors réécrit.
#
# Serveur qui héberge déjà un autre site avec son propre Caddy (ports 80/443
# pris) : ajoute PROXY_CADDY_CONTAINER=<nom du conteneur Caddy>. Le site rejoint
# le réseau de ce Caddy et un bloc pour le domaine est ajouté à son Caddyfile
# (copie de sauvegarde, validation, rechargement sans coupure).
set -euo pipefail

REPO_URL="https://github.com/paledebouna-lang/africa-football-hub.git"
INSTALL_DIR="${INSTALL_DIR:-/opt/africafoot}"
DOMAIN_DEFAULT="africafoot.org"
# Adresse et clé publiques du projet Supabase : elles sont de toute façon
# visibles dans le navigateur de chaque visiteur (ce ne sont pas des secrets).
SUPABASE_URL="https://knhljfthlvogaxpmsczl.supabase.co"
SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtuaGxqZnRobHZvZ2F4cG1zY3psIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYxODM0NzYsImV4cCI6MjEwMTc1OTQ3Nn0.3RFRl54KYTWd8f2mtbGttzmEX2yO9_fudiRX0v2NfdM"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }

# Lit une réponse au clavier même quand le script arrive par « curl | bash ».
# ask VARIABLE "Question" [secret|optional]
ask() {
  local var=$1 prompt=$2 mode=${3:-} value
  while :; do
    if [ "$mode" = secret ]; then
      IFS= read -r -s -p "$prompt : " value </dev/tty || die "impossible de lire au clavier"
      echo
    else
      IFS= read -r -p "$prompt : " value </dev/tty || die "impossible de lire au clavier"
    fi
    value=$(printf '%s' "$value" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
    if [ "$var" != DB_PASSWORD ]; then
      # Retire les guillemets autour d'une valeur collée depuis un fichier .env.
      value=${value#\"}; value=${value%\"}; value=${value#\'}; value=${value%\'}
      case $value in *\'*) echo "N'utilise pas d'apostrophe (') dans cette valeur."; continue ;; esac
    fi
    if [ -n "$value" ] || [ "$mode" = optional ]; then break; fi
    echo "Ce champ est obligatoire."
  done
  [ "$mode" = secret ] && [ -n "$value" ] && echo "   reçu (${#value} caractères)"
  printf -v "$var" '%s' "$value"
}

# Entoure une valeur de guillemets simples, lisibles par le shell et par Docker
# (ask() a déjà refusé les apostrophes, qui ne passeraient pas dans Docker).
quote() { printf "'%s'" "$1"; }

# Code un texte pour l'insérer dans une adresse (@ → %40, / → %2F, etc.).
urlencode() {
  local LC_ALL=C str=$1 i c out=""
  for ((i = 0; i < ${#str}; i++)); do
    c=${str:i:1}
    case $c in
      [a-zA-Z0-9.~_-]) out+=$c ;;
      *) out+=$(printf '%%%02X' "'$c") ;;
    esac
  done
  printf '%s' "$out"
}

# À partir de l'adresse « Transaction pooler » de Supabase et du mot de passe
# (donné à part, donc sans souci de caractères spéciaux), construit les deux
# adresses de base de données : courante (port 6543) et migrations (port 5432).
derive_db_urls() {
  local address=${1%%\?*} password=$2 user host db enc
  [[ $address =~ ^postgres(ql)?://([^:]+):(.*)@([^@/:]+):(5432|6543)/([^/]*)$ ]] || return 1
  user=${BASH_REMATCH[2]}; host=${BASH_REMATCH[4]}; db=${BASH_REMATCH[6]}
  case $host in *.pooler.supabase.com) ;; *) return 3 ;; esac
  [ -n "$password" ] || return 2
  enc=$(urlencode "$password")
  DATABASE_URL="postgresql://$user:$enc@$host:6543/$db?pgbouncer=true"
  DIRECT_URL="postgresql://$user:$enc@$host:5432/$db"
}

# Bloc Caddy du site, ajouté au Caddyfile d'un autre site qui garde les ports 80/443.
caddy_block() {
  cat <<BLOCK

# $1 (ajouté par deploy/install.sh d'africa-football-hub)
$1 {
	encode zstd gzip
	reverse_proxy africafoot-web:3000
}

www.$1 {
	redir https://$1{uri} permanent
}
BLOCK
}

# Repère le réseau et le Caddyfile du Caddy existant (PROXY_CADDY_CONTAINER).
shared_proxy_setup() {
  local c=$PROXY_CADDY_CONTAINER
  docker inspect "$c" >/dev/null 2>&1 || die "le conteneur Caddy « $c » n'existe pas (voir : docker ps)."
  PROXY_NETWORK=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' "$c" | head -n1)
  PROXY_CADDYFILE=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}' "$c")
  [ -n "$PROXY_NETWORK" ] || die "impossible de trouver le réseau du conteneur « $c »."
  [ -f "$PROXY_CADDYFILE" ] || die "le Caddy « $c » n'utilise pas un fichier Caddyfile monté depuis le serveur : je n'y touche pas. Ajoute le site à la main (voir deploy/README.md)."
  echo "Caddy existant : $c (réseau $PROXY_NETWORK, fichier $PROXY_CADDYFILE)"
}

# Ajoute le domaine au Caddy existant, après sauvegarde et validation.
configure_shared_caddy() {
  local domain=$1 file=$PROXY_CADDYFILE backup out
  backup="$file.avant-africafoot"
  if grep -qE "^[[:space:]]*$domain[[:space:],{]" "$file"; then
    echo "Le Caddy existant connaît déjà $domain."
  else
    [ -f "$backup" ] || cp -p "$file" "$backup"
    caddy_block "$domain" >>"$file"
    if ! out=$(docker exec "$PROXY_CADDY_CONTAINER" caddy validate --config /etc/caddy/Caddyfile 2>&1); then
      cat "$backup" >"$file"
      die "Caddy a refusé la nouvelle configuration ; l'autre site n'a pas été modifié (copie restaurée).
$(printf '%s' "$out" | tail -n 3)"
    fi
  fi
  docker exec "$PROXY_CADDY_CONTAINER" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 \
    || die "le rechargement de Caddy a échoué. Sauvegarde de son fichier : $backup"
  echo "Le Caddy de l'autre site a été rechargé avec $domain (sauvegarde : $backup)."
}

# write_env FICHIER : écrit le .env à partir des variables du script.
write_env() {
  local file=$1
  {
    echo "# Écrit par deploy/install.sh"
    echo "SITE_DOMAIN=$(quote "$DOMAIN")"
    echo "NEXT_PUBLIC_SITE_URL=$(quote "https://$DOMAIN")"
    echo "DATABASE_URL=$(quote "$DATABASE_URL")"
    echo "DIRECT_URL=$(quote "$DIRECT_URL")"
    echo "NEXT_PUBLIC_SUPABASE_URL=$(quote "$SUPABASE_URL")"
    echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=$(quote "$SUPABASE_ANON_KEY")"
    echo "SUPABASE_SERVICE_ROLE_KEY=$(quote "$SERVICE_ROLE_KEY")"
    echo "ADMIN_PASSWORD=$(quote "$ADMIN_PASSWORD")"
    echo "CRON_SECRET=$(quote "$CRON_SECRET")"
    if [ -n "${PROXY_NETWORK:-}" ]; then
      echo "COMPOSE_FILE=docker-compose.yml:docker-compose.shared.yml"
      echo "PROXY_NETWORK=$(quote "$PROXY_NETWORK")"
    fi
    [ -n "$API_FOOTBALL_KEY" ] && echo "API_FOOTBALL_KEY=$(quote "$API_FOOTBALL_KEY")"
    [ -n "$THESPORTSDB_KEY" ] && echo "THESPORTSDB_KEY=$(quote "$THESPORTSDB_KEY")"
    if [ -n "$SMTP_HOST" ]; then
      echo "SMTP_HOST=$(quote "$SMTP_HOST")"
      echo "SMTP_PORT=$(quote "$SMTP_PORT")"
      echo "SMTP_USER=$(quote "$SMTP_USER")"
      echo "SMTP_PASSWORD=$(quote "$SMTP_PASSWORD")"
    fi
  } >"$file"
  chmod 600 "$file"
}

# Réponses prises dans les variables d'environnement (AFH_AUTO=1), sans question.
auto_answers() {
  DOMAIN=${DOMAIN:-$DOMAIN_DEFAULT}
  [ -n "${DB_ADDRESS:-}" ] && [ -n "${DB_PASSWORD:-}" ] && [ -n "${ADMIN_PASSWORD:-}" ] \
    || die "il manque DB_ADDRESS, DB_PASSWORD ou ADMIN_PASSWORD."
  derive_db_urls "$DB_ADDRESS" "$DB_PASSWORD" || die "l'adresse de la base n'a pas le bon format."
  SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY:-}
  API_FOOTBALL_KEY=${API_FOOTBALL_KEY:-}
  THESPORTSDB_KEY=""
  SMTP_HOST=""; SMTP_PORT=""; SMTP_USER=""; SMTP_PASSWORD=""
  CRON_SECRET=$(openssl rand -hex 32)

  say "Test de la connexion à la base…"
  docker pull -q postgres:16-alpine >/dev/null
  local out
  out=$(timeout 120 docker run --rm postgres:16-alpine psql "$DIRECT_URL" -tAc 'select count(*) from "Club"' 2>&1) \
    || die "impossible de joindre la base : $(printf '%s' "$out" | tail -n 1)"
  echo "Connexion à la base réussie ($out clubs)."
}

ask_all() {
  if [ "${AFH_AUTO:-}" = 1 ]; then auto_answers; return; fi
  say "1/3 — Le domaine"
  ask DOMAIN "Nom de domaine (Entrée pour $DOMAIN_DEFAULT)" optional
  DOMAIN=${DOMAIN:-$DOMAIN_DEFAULT}

  say "2/3 — La base de données Supabase"
  cat <<'TXT'
Va sur https://supabase.com/dashboard → ton projet → bouton « Connect » (en haut)
→ onglet « Direct » → choisis « Transaction pooler » et copie l'adresse.
Colle-la TELLE QUELLE (avec [YOUR-PASSWORD] : ne remplace rien).
Le mot de passe te sera demandé juste après, séparément.
TXT
  local raw="" rc count
  docker pull -q postgres:16-alpine >/dev/null
  while :; do
    [ -n "$raw" ] || ask raw "Adresse de la base (colle-la ici)" secret
    ask DB_PASSWORD "Mot de passe de la base (sans crochets ; les caractères spéciaux sont acceptés)" secret
    # Si le mot de passe a été collé entre crochets, comme le [YOUR-PASSWORD] de Supabase.
    case $DB_PASSWORD in \[*\]) DB_PASSWORD=${DB_PASSWORD#\[}; DB_PASSWORD=${DB_PASSWORD%\]} ;; esac
    if ! derive_db_urls "$raw" "$DB_PASSWORD"; then
      rc=$?
      case $rc in
        3) echo "Utilise bien « Transaction pooler » (l'adresse contient pooler.supabase.com)." ;;
        2) echo "Le mot de passe est vide." ;;
        *) echo "Cette adresse n'a pas le bon format (elle doit ressembler à postgresql://postgres.xxx:[YOUR-PASSWORD]@...pooler.supabase.com:6543/postgres)." ;;
      esac
      raw=""
      continue
    fi
    echo "Test de la connexion à la base…"
    if count=$(timeout 120 docker run --rm postgres:16-alpine psql "$DIRECT_URL" -tAc 'select count(*) from "Club"' 2>&1); then
      echo "Connexion à la base réussie ($count clubs)."
      break
    fi
    echo "Échec : $(printf '%s' "$count" | tail -n 1)"
    case $count in
      *"authentication failed"*)
        echo "La base est joignable mais refuse ce mot de passe. Retape-le (sans crochets)."
        echo "En cas de doute, réinitialise-le puis tape le nouveau :"
        echo "  https://supabase.com/dashboard/project/knhljfthlvogaxpmsczl/database/settings → Reset database password"
        ;;
      *) echo "Vérifie l'adresse (« Transaction pooler »)."; raw="" ;;
    esac
  done

  cat <<'TXT'

Project Settings → API Keys → clé « service_role » (bouton « Reveal », puis copier).
Elle sert à l'administration pour envoyer les images.
TXT
  ask SERVICE_ROLE_KEY "Clé service_role" secret

  say "3/3 — Administration et synchronisation"
  ask ADMIN_PASSWORD "Mot de passe de l'administration du site (celui que tu veux)" secret
  ask API_FOOTBALL_KEY "Clé API-Football (la même que sur Vercel ; Entrée pour passer)" optional
  THESPORTSDB_KEY=""
  SMTP_HOST=""; SMTP_PORT=""; SMTP_USER=""; SMTP_PASSWORD=""
  local mail
  ask mail "Configurer l'envoi d'e-mails de notification ? (o/N)" optional
  case $mail in
    o|O|oui|Oui)
      while :; do
        ask SMTP_HOST "Serveur SMTP : le nom du serveur de messagerie, PAS une adresse e-mail (ex. mail.africafoot.org)"
        case $SMTP_HOST in *@*) echo "C'est une adresse e-mail. Il faut le nom du serveur (voir ton hébergeur de messagerie)." ;; *) break ;; esac
      done
      ask SMTP_PORT "Port SMTP (ex. 465)"
      ask SMTP_USER "Utilisateur SMTP (ex. noreply@exemple.org)"
      ask SMTP_PASSWORD "Mot de passe SMTP" secret
      ;;
  esac
  CRON_SECRET=$(openssl rand -hex 32)
}

public_ip() {
  curl -4 -fsS --max-time 10 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}'
}

main() {
  [ "$(id -u)" = 0 ] || die "lance ce script avec sudo (ou connecte-toi en root)."
  [ "${AFH_AUTO:-}" = 1 ] || [ -r /dev/tty ] || die "ce script a besoin d'un terminal interactif (connexion SSH)."

  say "Installation du site sur ce serveur"
  echo "Adresse IP de ce serveur : $(public_ip)"
  echo "→ Chez ton gestionnaire de domaine, crée deux enregistrements de type A"
  echo "  (africafoot.org et www) qui pointent vers cette adresse."

  say "Préparation du serveur (Docker, git)…"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq git curl ca-certificates openssl >/dev/null
  command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh

  # Le build du site demande de la mémoire : ajoute du swap si le serveur est petit.
  local mem_mb
  mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
  if [ "$mem_mb" -lt 3000 ] && [ "$(swapon --noheadings | wc -l)" = 0 ]; then
    echo "Peu de mémoire ($mem_mb Mo) : ajout de 2 Go de swap."
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi

  say "Téléchargement du site…"
  if [ -d "$INSTALL_DIR/.git" ]; then
    git -C "$INSTALL_DIR" pull --ff-only
  else
    git clone "$REPO_URL" "$INSTALL_DIR"
  fi
  cd "$INSTALL_DIR"
  if [ -n "${PROXY_CADDY_CONTAINER:-}" ]; then shared_proxy_setup; fi

  local reuse=""
  if [ -f .env ] && [ "${AFH_AUTO:-}" != 1 ]; then
    ask reuse "Un fichier .env existe déjà. Le garder ? (O/n)" optional
    case $reuse in n|N|non|Non) reuse="" ;; *) reuse=yes ;; esac
  fi

  if [ -z "$reuse" ]; then
    if [ -z "${PROXY_CADDY_CONTAINER:-}" ] && ! docker compose ps -q caddy 2>/dev/null | grep -q . && ss -ltnH '( sport = :80 or sport = :443 )' | grep -q .; then
      die "les ports 80/443 sont déjà utilisés par un autre programme (nginx, apache…). Arrête-le puis relance."
    fi
    ask_all
    write_env .env
  fi

  say "Construction et démarrage du site (5 à 10 minutes la première fois)…"
  docker compose up -d --build

  echo "Attente du démarrage…"
  local web status="" i
  web=$(docker compose ps -q web)
  for i in $(seq 1 60); do
    status=$(docker inspect --format '{{.State.Health.Status}}' "$web" 2>/dev/null || true)
    [ "$status" = healthy ] && break
    sleep 5
  done
  [ "$status" = healthy ] || { docker compose logs --tail 40 web; die "le site n'a pas démarré (voir ci-dessus). Envoie ce message à ton assistant."; }

  local domain ip dns_ip
  domain=$(sed -n "s/^SITE_DOMAIN='\(.*\)'$/\1/p" .env)
  if [ -n "${PROXY_CADDY_CONTAINER:-}" ]; then configure_shared_caddy "$domain"; fi
  ip=$(public_ip)
  dns_ip=$(getent ahostsv4 "$domain" | awk 'NR==1 {print $1}' || true)

  say "Le site fonctionne sur le serveur."
  if [ "$dns_ip" = "$ip" ]; then
    echo "Le DNS de $domain pointe bien ici. Le certificat HTTPS se prépare : ouvre https://$domain dans 1 à 2 minutes."
  else
    echo "Le DNS de $domain ne pointe pas encore vers ce serveur ($ip)."
    echo "Crée les enregistrements A (africafoot.org et www → $ip) ; le HTTPS s'activera tout seul ensuite."
  fi
  cat <<TXT

Dernière étape, dans Supabase (Authentication → URL Configuration) :
  • Site URL : https://$domain
  • Redirect URLs : ajoute https://$domain/**
Sans cela, la connexion des comptes renverrait vers l'ancienne adresse.

Pour mettre le site à jour plus tard, relance la même commande.
TXT
}

# Ne s'exécute que lancé directement (pas quand le fichier est « source »-é par un test).
if [ -z "${BASH_SOURCE[0]:-}" ] || [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
