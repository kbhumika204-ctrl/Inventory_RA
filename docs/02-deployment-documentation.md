# Deployment Documentation — Office Server & Cloud Dashboard

## 1. Office Server Requirements
- **CPU / RAM:** 4+ cores, 16 GB RAM (32 GB recommended for 500k SKUs + concurrent imports).
- **Storage:** **Two mirrored NVMe/SSD disks (RAID-1)** minimum 500 GB.
- **Power:** Online UPS with graceful shutdown support.
- **Network:** Static local LAN IP (e.g., `192.168.1.50`). **Never expose port `5432` or the office app to the public internet.**
- **OS & Runtimes:** Windows Server / Windows 11 Pro or Linux LTS, Node.js 22+, PostgreSQL 16+.

## 2. PostgreSQL Tuning Baseline (16 GB RAM Server)
```ini
shared_buffers = 4GB
effective_cache_size = 12GB
work_mem = 16MB
maintenance_work_mem = 512MB
wal_level = replica
max_connections = 100
```

## 3. Office Application Setup
1. Copy `.env.example` to `.env.local` and configure:
   - `DATABASE_URL`
   - `SESSION_SECRET` (random 64-hex string)
   - `COOKIE_SECURE=true` (when served behind HTTPS proxy)
   - `CLOUD_SYNC_URL` & `CLOUD_SYNC_SECRET`
   - `BACKUP_ENCRYPTION_KEY` & `BACKUP_OFFSITE_REMOTE`
2. Install, migrate, seed, build, and start:
   ```powershell
   npm.cmd install
   npm.cmd run db:migrate
   npm.cmd run db:seed
   npm.cmd run build
   npm.cmd run start
   ```
3. Run background workers as persistent services (e.g., NSSM / PM2 / Task Scheduler):
   - Bulk import worker: `npm.cmd run worker:import`
   - Daily sync worker (e.g., 21:00 IST): `npm.cmd run worker:sync`
   - Nightly encrypted backup (e.g., 22:00 IST): `scripts/backup-encrypted.ps1`

## 4. Internal LAN HTTPS
Place **Caddy** or **Nginx** in front of `localhost:3000` using a local CA certificate (`mkcert` / internal CA) so office passwords and sessions remain encrypted inside the LAN.

## 5. Cloud Dashboard Deployment
- Deploy the Next.js dashboard to **Vercel** (or an **India-region server** if the client declines Neon Singapore).
- Initialize reporting PostgreSQL with `db/cloud/001_cloud_reporting_schema.sql`.
- Set `CLOUD_SYNC_SECRET` identical to the office server.
- Configure the online dashboard's DB connection using the read-only `dashboard_reader` PostgreSQL role.
