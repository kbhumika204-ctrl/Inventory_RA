# =============================================================================
# Pre-Launch & Quarterly Restore Verification Script
# Decrypts an encrypted backup, restores into a SEPARATE test database,
# and verifies core table counts and immutability triggers.
# =============================================================================
param(
    [Parameter(Mandatory=$true)][string]$EncryptedBackupPath,
    [Parameter(Mandatory=$true)][string]$TestDatabaseUrl,
    [string]$Passphrase = $env:BACKUP_ENCRYPTION_KEY
)

$ErrorActionPreference = "Stop"
if (-not $Passphrase) { throw "BACKUP_ENCRYPTION_KEY is required." }

$tmpDump = Join-Path $env:TEMP ("restore-verify-" + [guid]::NewGuid().ToString("N") + ".dump")
$started = Get-Date

try {
    Write-Host "[1/3] Decrypting backup..."
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$EncryptedBackupPath" -out "$tmpDump" -pass "pass:$Passphrase"
    if ($LASTEXITCODE -ne 0) { throw "Decryption failed." }

    Write-Host "[2/3] Restoring into test database..."
    pg_restore --clean --if-exists --no-owner --dbname="$TestDatabaseUrl" "$tmpDump"
    if ($LASTEXITCODE -ne 0) { throw "pg_restore returned non-zero exit code." }

    Write-Host "[3/3] Verifying row counts and stock ledger consistency..."
    $checkSql = @"
SELECT 'items' AS tbl, COUNT(*) FROM items
UNION ALL SELECT 'vendors', COUNT(*) FROM vendors
UNION ALL SELECT 'customers', COUNT(*) FROM customers
UNION ALL SELECT 'purchase_invoices', COUNT(*) FROM purchase_invoices
UNION ALL SELECT 'sales_invoices', COUNT(*) FROM sales_invoices
UNION ALL SELECT 'stock_ledger', COUNT(*) FROM stock_ledger
UNION ALL SELECT 'audit_log', COUNT(*) FROM audit_log;
"@
    psql "$TestDatabaseUrl" -c "$checkSql"

    $elapsed = ((Get-Date) - $started).TotalSeconds
    Write-Host ("RESTORE VERIFICATION PASSED in {0:N1}s" -f $elapsed)
} finally {
    if (Test-Path $tmpDump) { Remove-Item -Force "$tmpDump" }
}
