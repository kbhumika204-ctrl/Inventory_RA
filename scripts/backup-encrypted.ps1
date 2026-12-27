# =============================================================================
# Nightly Encrypted PostgreSQL & Photo Backup Script (Windows Office Server)
# Requires: pg_dump, openssl (or 7-Zip AES-256), and optional rclone for off-site
# Schedule via Windows Task Scheduler daily (e.g. 22:00 IST).
# =============================================================================
param(
    [string]$DatabaseUrl = $env:DATABASE_URL,
    [string]$BackupDir = "D:\InventoryBackups",
    [string]$PhotosDir = "D:\Inventory\storage\photos",
    [string]$Passphrase = $env:BACKUP_ENCRYPTION_KEY,
    [string]$OffsiteRemote = $env:BACKUP_OFFSITE_REMOTE, # e.g. rclone remote "b2:inv-backups"
    [int]$RetentionDays = 30
)

$ErrorActionPreference = "Stop"

if (-not $DatabaseUrl) { throw "DATABASE_URL is required." }
if (-not $Passphrase)  { throw "BACKUP_ENCRYPTION_KEY is required (never store plaintext backups)." }

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$dumpFile = Join-Path $BackupDir "inventory-$stamp.dump"
$encDump  = "$dumpFile.enc"
$shaFile  = "$encDump.sha256"

Write-Host "[1/4] Dumping PostgreSQL database..."
pg_dump --format=custom --compress=9 --file="$dumpFile" "$DatabaseUrl"
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed." }

Write-Host "[2/4] Encrypting backup with AES-256-CBC (PBKDF2)..."
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -in "$dumpFile" -out "$encDump" -pass "pass:$Passphrase"
if ($LASTEXITCODE -ne 0) { throw "Encryption failed." }
Remove-Item -Force "$dumpFile"

$hash = (Get-FileHash -Algorithm SHA256 "$encDump").Hash
"$hash  $(Split-Path -Leaf $encDump)" | Out-File -Encoding ascii "$shaFile"

if (Test-Path $PhotosDir) {
    $photoZip = Join-Path $BackupDir "photos-$stamp.zip"
    $photoEnc = "$photoZip.enc"
    Compress-Archive -Path "$PhotosDir\*" -DestinationPath "$photoZip" -Force
    openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -in "$photoZip" -out "$photoEnc" -pass "pass:$Passphrase"
    Remove-Item -Force "$photoZip"
}

if ($OffsiteRemote) {
    Write-Host "[3/4] Uploading encrypted backup off-site to $OffsiteRemote ..."
    rclone copy "$encDump" "$OffsiteRemote"
    rclone copy "$shaFile" "$OffsiteRemote"
    if ($LASTEXITCODE -ne 0) { throw "Off-site upload failed." }
} else {
    Write-Warning "[3/4] BACKUP_OFFSITE_REMOTE not set. Off-site copy MUST be enabled before production launch."
}

Write-Host "[4/4] Cleaning local backups older than $RetentionDays days..."
Get-ChildItem -Path $BackupDir -Filter "*.enc*" |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$RetentionDays) } |
    Remove-Item -Force

Write-Host "BACKUP SUCCEEDED: $encDump (SHA256: $hash)"
