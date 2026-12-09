[CmdletBinding()]
param(
  [string]$DatabaseHost = 'mysql-20da191a-yalavarthiaryan068-e822.c.aivencloud.com',
  [int]$DatabasePort = 13701,
  [string]$CertificatePath
)
$ErrorActionPreference = 'Stop'
$backupPath = Join-Path $PSScriptRoot '..\local-test-data\doctor-demo-2026-12-09.sql'
$backupPath = (Resolve-Path -LiteralPath $backupPath).Path
if (-not $CertificatePath) { $CertificatePath = Read-Host 'Full path to the downloaded Aiven CA certificate' }
$CertificatePath = $CertificatePath.Trim().Trim('"')
$CertificatePath = (Resolve-Path -LiteralPath $CertificatePath).Path
if (-not (Get-Content -LiteralPath $CertificatePath -Raw).Contains('-----BEGIN CERTIFICATE-----')) {
  throw 'The selected file is not a PEM CA certificate.'
}
Get-Command docker -ErrorAction Stop | Out-Null
Write-Host 'First disconnect the Workbench connection so no earlier import can continue.'
$ready = Read-Host 'Have you disconnected Workbench and stopped its import? Type YES'
if ($ready -cne 'YES') { throw 'Import stopped. Disconnect Workbench first.' }
$securePassword = Read-Host 'Aiven password (hidden)' -AsSecureString
$previousPassword = [Environment]::GetEnvironmentVariable('MYSQL_PWD','Process')
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
  # Docker inherits the password by variable name; it is never a command argument.
  [Environment]::SetEnvironmentVariable('MYSQL_PWD',[Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer),'Process')
  $dockerArgs = @('run','--rm','--env','MYSQL_PWD',
    '--mount',"type=bind,source=$backupPath,target=/import/doctor-demo.sql,readonly",
    '--mount',"type=bind,source=$CertificatePath,target=/import/ca.pem,readonly",
    'mysql:8.4','mysql',"--host=$DatabaseHost","--port=$DatabasePort",'--user=avnadmin',
    '--ssl-mode=VERIFY_IDENTITY','--ssl-ca=/import/ca.pem','--default-character-set=utf8mb4',
    '--batch','--skip-column-names','defaultdb')
  Write-Host 'Checking TLS connection and confirming the target database is empty...'
  $countOutput = & docker @dockerArgs '--execute' "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='defaultdb';"
  if ($LASTEXITCODE -ne 0) { throw 'Connection check failed. No import was attempted.' }
  if (($countOutput -join '').Trim() -ne '0') { throw 'The target database is not empty. No import was attempted; do not overwrite it.' }
  Write-Host 'Importing the existing demo database. Please wait; this can take several minutes...'
  & docker @dockerArgs '--execute' 'source /import/doctor-demo.sql'
  if ($LASTEXITCODE -ne 0) { throw 'Import failed and may be partial. Save the first error; do not rerun or delete tables.' }
  Write-Host 'Import finished. Verifying record counts...'
  & docker @dockerArgs '--execute' "SELECT 'Patients',COUNT(*) FROM patient_accounts UNION ALL SELECT 'Appointments',COUNT(*) FROM appointment_requests UNION ALL SELECT 'Reviews',COUNT(*) FROM public_review_submissions UNION ALL SELECT 'Staff',COUNT(*) FROM staff_users;"
  if ($LASTEXITCODE -ne 0) { throw 'Import finished but verification failed. Save the error before proceeding.' }
} finally {
  [Environment]::SetEnvironmentVariable('MYSQL_PWD',$previousPassword,'Process')
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  $securePassword.Dispose()
}
