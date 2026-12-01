<#
.SYNOPSIS
  Downloads a fresh MOMO database backup from the Raspberry Pi and verifies it (PowerShell 7).
.DESCRIPTION
  Runs deploy/backup.sh on the Pi over ssh (a consistent copy of the live database), downloads
  the gzip with scp and checks it locally: gzip integrity, and - when Python is installed -
  PRAGMA integrity_check and the number of samples. Contains no secrets: authentication is your
  own ssh key (its public part must be in /home/momo/.ssh/authorized_keys).
  The backup contains participants' personal data: store it only on an encrypted disk (BitLocker).
.EXAMPLE
  ./pull-backup.ps1 -HostName pi.example.com -Destination D:\momo-backups
#>
param(
    [Parameter(Mandatory)][string]$HostName,
    [int]$Port = 2025,
    [string]$User = 'momo',
    [string]$Destination = (Join-Path $HOME 'momo-backups'),
    [string]$KeyPath
)

$ErrorActionPreference = 'Stop'

$sshArgs = @('-p', $Port)
$scpArgs = @('-P', $Port)
if ($KeyPath) {
    $sshArgs += @('-i', $KeyPath)
    $scpArgs += @('-i', $KeyPath)
}
$target = "$User@$HostName"

New-Item -ItemType Directory -Force -Path $Destination | Out-Null

# backup.sh prints the path of the new backup on its last line
$remotePath = "$(& ssh @sshArgs $target 'bash ~/app/deploy/backup.sh' | Select-Object -Last 1)".Trim()
if ($LASTEXITCODE -ne 0 -or -not $remotePath) { throw 'Creating the backup on the Pi failed.' }

$local = Join-Path $Destination (Split-Path -Leaf $remotePath)
& scp @scpArgs "${target}:$remotePath" $local
if ($LASTEXITCODE -ne 0) { throw 'Downloading the backup failed.' }

# Verification: unpack to a temporary file
$tmp = [System.IO.Path]::GetTempFileName()
try {
    $in = [System.IO.File]::OpenRead($local)
    try {
        $gzip = [System.IO.Compression.GZipStream]::new($in, [System.IO.Compression.CompressionMode]::Decompress)
        $out = [System.IO.File]::Create($tmp)
        try { $gzip.CopyTo($out) } finally { $out.Dispose(); $gzip.Dispose() }
    } finally { $in.Dispose() }
    Write-Host "gzip OK: $local"

    $python = @('py', 'python') | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue } | Select-Object -First 1
    if (-not $python) {
        Write-Warning 'Python not found: only the gzip was verified.'
        return
    }
    $pyArgs = if ($python -eq 'py') { @('-3') } else { @() }
    $code = @'
import sqlite3, sys
c = sqlite3.connect(sys.argv[1])
print("integrity_check:", c.execute("PRAGMA integrity_check").fetchone()[0])
print("samples:", c.execute("SELECT COUNT(*) FROM samples").fetchone()[0])
c.close()
'@
    $result = & $python @pyArgs -c $code $tmp
    if ($LASTEXITCODE -ne 0) { throw 'Backup verification failed.' }
    $result | ForEach-Object { Write-Host $_ }
    if ($result -notcontains 'integrity_check: ok') { throw 'integrity_check did not return ok.' }
} finally {
    Remove-Item -Force $tmp -ErrorAction SilentlyContinue
}
