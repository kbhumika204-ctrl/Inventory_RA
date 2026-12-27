# Backup & Disaster Recovery Procedure

## 1. Backup Policy (3-2-1 Rule)
- **Frequency:** Nightly automated encrypted backup at 22:00 IST via `scripts/backup-encrypted.ps1`.
- **Encryption:** AES-256-CBC with PBKDF2 (`200,000` iterations). Plaintext dumps are deleted immediately after encryption.
- **Integrity:** SHA-256 checksum saved alongside every encrypted backup (`.sha256`).
- **Scope:** Full PostgreSQL custom-format dump (`--format=custom --compress=9`) + Product Photos archive (`photos-*.zip.enc`).
- **Off-Site Copy:** Upload encrypted backups nightly using `rclone` to encrypted off-site object storage (`BACKUP_OFFSITE_REMOTE`).
- **Retention:** 30 daily backups locally + long-term monthly archive off-site (confirm statutory retention period with CA).
- **Important:** The online cloud reporting database is **NOT** a backup because it omits vendor bank details, audit logs, and full transactional history.

## 2. Pre-Launch & Quarterly Restore Test
Always verify recoverability against a **separate test database**:
```powershell
.\scripts\restore-test.ps1 `
  -EncryptedBackupPath "D:\InventoryBackups\inventory-YYYYMMDD-HHMMSS.dump.enc" `
  -TestDatabaseUrl "postgresql://postgres:PASS@localhost:5432/inventory_restore_test"
```

## 3. Disaster Recovery Runbook (Server Failure)
1. Provision replacement hardware / OS with PostgreSQL 16+ and Node.js.
2. Download the latest encrypted `.dump.enc`, `.sha256`, and `photos-*.zip.enc` from off-site storage.
3. Verify SHA-256 checksum matches `.sha256`.
4. Decrypt with `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000` using the offline-stored `BACKUP_ENCRYPTION_KEY`.
5. Restore DB with `pg_restore --clean --if-exists --dbname="$DATABASE_URL"`.
6. Extract photos into `PHOTO_STORAGE_DIR`.
7. Start app (`npm.cmd run start`) and verify `/api/v1/health`, `scripts/benchmark-db.mjs` ledger reconciliation, and audit log.
8. Run `npm.cmd run worker:sync` once recovered to align the cloud dashboard.
