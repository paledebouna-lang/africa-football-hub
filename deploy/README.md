# Héberger le site sur un VPS

Le site tourne dans 3 conteneurs Docker (voir `docker-compose.yml`) :

| Conteneur | Rôle |
|---|---|
| `web` | le site Next.js (build « standalone ») |
| `caddy` | HTTPS automatique (Let's Encrypt) et proxy vers le site |
| `cron` | les tâches planifiées de `vercel.json` (synchro des scores 2 fois par jour, actualités, valorisations) |

**La base de données reste sur Supabase** : rien à migrer, les données et les comptes ne bougent pas.

## Prérequis

- Un VPS Linux (Ubuntu 22.04/24.04 ou Debian 12), **2 Go de RAM minimum** (le build du site en consomme beaucoup ; avec 1 Go, ajoute 2 Go de swap).
- Un nom de domaine dont tu peux modifier le DNS.
- Les ports 80 et 443 ouverts.

## Méthode simple : l'installateur guidé

Connecte-toi en SSH au serveur, puis colle cette seule commande :

```bash
curl -fsSL https://raw.githubusercontent.com/paledebouna-lang/africa-football-hub/main/deploy/install.sh | sudo bash
```

Il installe Docker, télécharge le site, **te pose quelques questions** (domaine, adresse de la base Supabase,
clé `service_role`, mot de passe de l'administration, clé API-Football), écrit le fichier `.env`,
teste la connexion à la base et démarre le site. Les adresses publiques de Supabase sont déjà remplies,
et le `CRON_SECRET` est généré automatiquement. Pour mettre le site à jour plus tard, relance la même commande.

Le reste de ce guide (installation manuelle) n'est utile que si tu veux tout faire à la main.

## Installation manuelle

```bash
# 1. Docker
curl -fsSL https://get.docker.com | sh

# 2. Le code
git clone https://github.com/paledebouna-lang/africa-football-hub.git
cd africa-football-hub

# 3. La configuration
cp .env.example .env
chmod 600 .env
nano .env
```

Dans `.env`, reprends **les mêmes valeurs que dans Vercel** (Settings → Environment Variables) :
`DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, `CRON_SECRET`, `API_FOOTBALL_KEY`, `THESPORTSDB_KEY`, `SMTP_*`…
Ajoute ces deux lignes avec ton domaine :

```
SITE_DOMAIN=exemple.org
NEXT_PUBLIC_SITE_URL=https://exemple.org
```

> Mets entre guillemets toute valeur contenant `&`, `$` ou un espace : le fichier est lu par le shell au moment du build.

```bash
# 4. Construire et démarrer (le premier build prend quelques minutes)
docker compose up -d --build
```

## Serveur qui héberge déjà un autre site

Si les ports 80/443 sont pris par le Caddy d'un autre site (conteneur Docker), l'installateur s'arrête. Pour partager le serveur,
relance-le en lui donnant le nom du conteneur Caddy existant (`docker ps`) :

```bash
curl -fsSL https://raw.githubusercontent.com/paledebouna-lang/africa-football-hub/main/deploy/install.sh | PROXY_CADDY_CONTAINER=nom-du-caddy bash
```

Il n'installe pas de second Caddy : le site rejoint le réseau Docker de l'existant (`docker-compose.shared.yml`) et un bloc
pour ton domaine est ajouté au `Caddyfile` de l'autre site, après une copie de sauvegarde (`Caddyfile.avant-africafoot`),
une validation et un rechargement sans coupure. Si Caddy refuse la configuration, le fichier est restauré et l'autre site
n'est pas touché. Si ce Caddy n'utilise pas un fichier monté depuis le serveur, ajoute à la main :

```
africafoot.org {
	encode zstd gzip
	reverse_proxy africafoot-web:3000
}
```

## DNS et HTTPS

Chez ton gestionnaire de domaine, crée un enregistrement **A** `exemple.org` (et `www`) vers l'IP du VPS.
Caddy obtient le certificat tout seul dès que le DNS répond (compte 1 à 2 minutes). `www` redirige vers le domaine principal.

## Supabase

Dans Supabase → Authentication → URL Configuration, mets le nouveau domaine dans **Site URL** et ajoute
`https://exemple.org/**` aux **Redirect URLs**, sinon la connexion des comptes renverra vers l'ancienne adresse.

## Basculer sans coupure

1. Installe et teste le VPS pendant que Vercel continue de servir le site (tu peux tester avec une entrée `hosts` ou un sous-domaine `test.exemple.org`).
2. Vérifie : `curl -I https://exemple.org/fr`, la connexion à `/admin`, le bouton « Synchroniser maintenant » dans Administration → Synchronisation.
3. Fais pointer le domaine vers le VPS.
4. **Désactive Vercel** (mets le projet en pause, ou supprime la section `crons` de `vercel.json`) : sinon ses tâches planifiées continuent de tourner et la synchro des scores s'exécute en double, ce qui consomme les quotas des API.

Retour arrière : remets l'ancien enregistrement DNS.

## Au quotidien

```bash
git pull && docker compose up -d --build      # mettre à jour le site
docker compose run --rm migrate               # appliquer de nouvelles migrations Prisma
docker compose logs -f web                    # journal du site
docker compose logs -f cron                   # journal des tâches planifiées
docker compose ps                             # état des conteneurs
```

Les tâches planifiées ont les mêmes horaires que sur Vercel (UTC) :
synchro des scores à 10 h 30 et 22 h 30, actualités à 6 h, valorisations le 1er janvier/avril/juillet/octobre.
Sur un VPS elles ne sont plus limitées à 5 minutes.

## Sécurité conseillée

```bash
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable
```

Connexion SSH par clé uniquement, et `.env` en lecture réservée (`chmod 600 .env`) : il contient les clés de la base et de l'administration.
