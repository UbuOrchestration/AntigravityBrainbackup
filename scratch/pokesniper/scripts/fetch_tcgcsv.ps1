param(
  [Parameter(Mandatory=$true)][string]$OutDir
)
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }

$gids = @(23237, 23821, 24722, 24541, 24448, 24831, 24269, 23651, 24325, 24326, 23353, 23473, 24380, 24688, 24655, 24073, 23120, 24587, 23381, 23537, 23286, 23529, 23228, 22873)

function Download-JsonFeed([string]$Url, [string]$Dest) {
  if ((Test-Path $Dest) -and ((Get-Item $Dest).LastWriteTime -gt (Get-Date).AddHours(-6)) -and ((Get-Item $Dest).Length -gt 200)) {
    return
  }
  for ($i = 1; $i -le 3; $i++) {
    try {
      Invoke-WebRequest -Uri $Url -UserAgent "PokeSniper-Local/1.0.0" -OutFile $Dest -UseBasicParsing -TimeoutSec 15
      Start-Sleep -Milliseconds 120
      return
    } catch {
      if ($i -eq 3) { Write-Warning "Failed $Url : $($_.Exception.Message)" }
      Start-Sleep -Milliseconds (400 * $i)
    }
  }
}

foreach ($gid in $gids) {
  Download-JsonFeed "https://tcgcsv.com/tcgplayer/3/$gid/products" (Join-Path $OutDir "prods_$gid.json")
  Download-JsonFeed "https://tcgcsv.com/tcgplayer/3/$gid/prices" (Join-Path $OutDir "prices_$gid.json")
}
Write-Output "Synced $($gids.Count) group feeds."
