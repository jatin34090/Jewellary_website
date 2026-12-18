# Deployment runbook

The production stack is `docker-compose.prod.yml` (Compose project `vrinoor`). It runs beside other projects on the
Hostinger VPS, including Store Builder, and shares none of their names, networks, volumes or host ports. Its only
published ports are `127.0.0.1:13000` (storefront) and `127.0.0.1:13001` (API). A separate Nginx site file forwards
the public domain to them.

## Owner actions before the first deploy

1. Point the domain's DNS `A` record at the VPS.
2. Check the VPS for conflicts: `docker ps`, `docker network ls`, `docker volume ls` must show no `vrinoor-*` names, and
   ports 13000 and 13001 must be free (`ss -ltn`).
3. Clone the repository to `/opt/vrinoor`. Copy `.env.production.example` to `.env.production`, fill every value, and run
   `chmod 600 .env.production`. Generate secrets on the server (see the comments in the example file).
4. Enable the HTTP part of the site (copy `infrastructure/nginx/vrinoor.conf.example`, adjust the domain, `nginx -t`,
   reload). Then issue the certificate with a webroot challenge, so no other site's configuration changes:
   `certbot certonly --webroot -w /var/www/html -d <domain>`. Then reload Nginx again.

## Deploy

```powershell
cd /opt/vrinoor
bash infrastructure/scripts/backup-postgres.sh          # always back up first
docker compose -p vrinoor -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -p vrinoor -f docker-compose.prod.yml --env-file .env.production ps
curl -fsS http://127.0.0.1:13001/api/v1/health/live     # must return ok
```

The `migrate` job applies pending migrations before the API starts. If it fails, the API does not start. Read its logs
with `docker compose -p vrinoor -f docker-compose.prod.yml logs migrate`.

Smoke test after deploy: the storefront home page loads over HTTPS, sign-in works, and a catalogue page shows products.

## Backups

- `infrastructure/scripts/backup-postgres.sh` writes a verified custom-format dump to `/var/backups/vrinoor` and keeps the
  newest 14. Schedule it with cron only after the owner approves the schedule.
- Before go-live, test a restore into a scratch database, never over the live one:
  `docker compose -p vrinoor -f docker-compose.prod.yml exec -T postgres pg_restore -U "$POSTGRES_USER" -d <scratch-db> --no-owner < <dump>`.

## Rollback

- Migrations are forward-only. Every migration so far is additive, so the previous image works with the newer schema.
- To roll back the code, keep the previous image tag, set `VRINOOR_VERSION` to it, and run `up -d` again.
- To roll back data, restore the pre-deploy backup into a new database and switch `POSTGRES_DB`. This is a manual step
  that needs owner approval.

## Rules for the shared VPS

- Change only the VRINOOR Nginx site file. Never edit other sites or `nginx.conf`, and always run `nginx -t` first.
- Stop the stack with `docker compose -p vrinoor ... stop`. Never use `down -v` or `docker system prune` on this host.
- Never publish the database or Redis port.

## Not yet verified

- A live Razorpay payment, live Shiprocket courier booking, and Cloudinary uploads. These need the live keys and the
  owner's approval.
- The Docker images have not been built on this machine yet. Docker Desktop's storage was read-only during the last
  attempt.
- The seven-second row-lock anomaly (see `docs/payment-reconciliation.md`) is still open.
