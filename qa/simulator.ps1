param([ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$Label='trial')
# Run in Windows PowerShell from travel/. Only a temporary copy of the demo text is changed.
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$work=Join-Path $PSScriptRoot ('qa-sori-'+[guid]::NewGuid().ToString('N'))
$web=Join-Path $work 'dist'
$out=Join-Path $PSScriptRoot $Label
if(Test-Path -LiteralPath $out){throw "Choose an unused result label: $Label"}
$null=New-Item -ItemType Directory -Path $work
$src=@('두 분이세요?', '네, 창가 자리가 있을까요?', '창가 자리는 15분 정도 기다리셔야 해요.', '테라스는 바로 앉을 수 있나요?', '네, 바깥쪽에 두 자리 있어요.', '그럼 테라스로 부탁드릴게요.')
$fixture=@(
 '12월 21일이 아니라 12월 23일 오후 다섯 시에 출발합니다.',
 '현금으로 결제하시면 통행료는 128,500원입니다. 환불은 안돼요',
 '지금 예약하시면 내일 아침 7시 40분 기차를 탈 수 있습니다.',
 '네, 그렇지만 아무 때나 표를 취소할 수 있는 건 아닙니다.',
 '미리예약하신객실은무료취소가불가능합니다당일취소엔숙박료전액이청구됩니다',
 '모두결제하실때영수증과여권을함께보여주시면즉시세금환급을받으실수있답니다'
)
$utf8=[Text.UTF8Encoding]::new($false)
$oldProfile=$env:WEBVIEW2_USER_DATA_FOLDER
$oldArgs=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$sim=$null
$http=$null
$wc=New-Object Net.WebClient
$wc.Proxy=$null
function Get-LoopbackPort {
 $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
 $listener.Start()
 try{return $listener.LocalEndpoint.Port}finally{$listener.Stop()}
}

function Send-HudInput([string]$action) {
 $wc.Headers['Content-Type']='application/json'
 $null=$wc.UploadString("$api/input",'POST',(@{action=$action}|ConvertTo-Json -Compress))
}
function Save-HudFrame([byte[]]$bytes,[string]$name){
 $stream=[IO.MemoryStream]::new($bytes)
 $raw=[Drawing.Image]::FromStream($stream)
 if($raw.Width -ne 576 -or $raw.Height -ne 288){throw 'Unexpected resolution'}
 $view=[Drawing.Bitmap]::new(576,288)
 $g=[Drawing.Graphics]::FromImage($view)
 $g.Clear([Drawing.Color]::Black)
 $g.DrawImageUnscaled($raw,0,0)
 $view.Save((Join-Path $out "$name.png"),[Drawing.Imaging.ImageFormat]::Png)
 $g.Dispose();$raw.Dispose();$view.Dispose();$stream.Dispose()
}
function Get-HudHash([byte[]]$bytes){
 return [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','')
}
try {
 Add-Type -AssemblyName System.Drawing
 $sha=[Security.Cryptography.SHA256]::Create()
 Copy-Item -LiteralPath (Join-Path $root 'dist') -Destination $web -Recurse
 $js=Get-ChildItem -LiteralPath (Join-Path $web 'assets') -Filter 'index-*.js' | Select-Object -First 1
 $sourceHash=(Get-FileHash -LiteralPath $js.FullName).Hash
 $code=[IO.File]::ReadAllText($js.FullName)
 for($i=0;$i -lt $src.Length;$i++){
   if(!$code.Contains($src[$i])){throw "Demo line $i missing"}
   $code=$code.Replace($src[$i],$fixture[$i])
 }
 [IO.File]::WriteAllText($js.FullName,$code,$utf8)
 $null=New-Item -ItemType Directory -Path $out
 $port=Get-LoopbackPort
 $automation=Get-LoopbackPort
 $url="http://127.0.0.1:$port/"
 $api="http://127.0.0.1:$automation/api"
 $http=Start-Process -WindowStyle Hidden -FilePath (Get-Command python.exe).Source -ArgumentList @('-m','http.server',$port,'--bind','127.0.0.1') -WorkingDirectory $web -PassThru
 Start-Sleep -Milliseconds 750
 $html=$wc.DownloadString($url)
 if(!$html.Contains('id="start"')){throw 'App HTML not found'}
 $env:WEBVIEW2_USER_DATA_FOLDER=(Join-Path $work 'wv')
 $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--disable-background-networking --disable-component-update --disable-sync --no-first-run --no-proxy-server --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"'
 $exe=Join-Path $root 'node_modules/@evenrealities/sim-win32-x64/bin/evenhub-simulator.exe'
 if(!(Test-Path -LiteralPath $exe)){
  $exe=(Resolve-Path -LiteralPath (Join-Path $root '../node_modules/@evenrealities/sim-win32-x64/bin/evenhub-simulator.exe')).Path
 }
 $sim=Start-Process -WindowStyle Hidden -FilePath $exe -ArgumentList @($url,'--automation-port',$automation,'--config','sori.toml','--no-glow') -WorkingDirectory $work -PassThru -RedirectStandardError (Join-Path $work 'sim.log')
 for($i=0;$i -lt 25;$i++) {
   if($sim.HasExited){Get-Content (Join-Path $work 'sim.log') -Tail 5;throw 'Simulator ended'}
   try{if($wc.DownloadString("$api/ping").Contains('pong')){break}}catch{}
   Start-Sleep -Milliseconds 250
 }
 Start-Sleep -Milliseconds 2300

 $frames=[ordered]@{}
 $names=@('dense','previous','natural','numbers-previous','numbers')
 for($i=0;$i -lt $names.Count;$i++){
  if($i -gt 0){Send-HudInput 'up';Start-Sleep -Milliseconds 450}
  $bytes=$wc.DownloadData("$api/screenshot/glasses")
  $frames[$names[$i]]=Get-HudHash $bytes
  Save-HudFrame $bytes $names[$i]
 }
 if(($frames.Values | Sort-Object -Unique).Count -ne 5){throw 'Expected 5 different history positions'}
 $runs=@()
 $unknown=@{}
 # Alternate at approximately 100 ms per event. Poll as fast as the API allows.
 for($i=0;$i -lt 20;$i++){
  $action=if($i%2 -eq 0){'down'}else{'up'}
  $target=if($action -eq 'down'){'numbers-previous'}else{'numbers'}
  $samples=0;$firstTarget=$null;$other=0
  $timer=[Diagnostics.Stopwatch]::StartNew()
  Send-HudInput $action
  do {
   $bytes=$wc.DownloadData("$api/screenshot/glasses")
   $ms=$timer.ElapsedMilliseconds
   $hash=Get-HudHash $bytes
   $samples++
   if($hash -eq $frames[$target] -and $null -eq $firstTarget){$firstTarget=$ms}
   if($hash -ne $frames.numbers -and $hash -ne $frames['numbers-previous']){
    $other++
    if(!$unknown.ContainsKey($hash)){$unknown[$hash]=$bytes}
   }
   Start-Sleep -Milliseconds 5
  }while($timer.ElapsedMilliseconds -lt 100)
  $runs+=[ordered]@{action=$action;elapsedMs=$timer.ElapsedMilliseconds;samples=$samples;firstTargetMs=$firstTarget;other=$other}
 }
 Start-Sleep -Milliseconds 450
 $restored=(Get-HudHash ($wc.DownloadData("$api/screenshot/glasses"))) -eq $frames.numbers
 $n=0
 foreach($k in $unknown.Keys){$n++;Save-HudFrame $unknown[$k] "transition-$n"}
 $result=[ordered]@{bundle=$js.Name;sha256=$sourceHash;demoText=$fixture;rawFrames=$frames;trials=$runs;otherFrames=$n;restored=$restored}
 [IO.File]::WriteAllText((Join-Path $out 'results.json'),($result|ConvertTo-Json -Depth 5),$utf8)
 Write-Output ($result|ConvertTo-Json -Depth 5 -Compress)
 if(!$restored){throw 'Rapid sequence did not settle on the expected frame'}
}finally{
 $wc.Dispose()
 foreach($process in @($sim,$http)){if($process -and !$process.HasExited){Stop-Process -InputObject $process -Force;$null=$process.WaitForExit(3000)}}
 Start-Sleep -Milliseconds 1500

 $env:WEBVIEW2_USER_DATA_FOLDER=$oldProfile
 $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$oldArgs
 if((Resolve-Path -LiteralPath $work).Path -ne $work -or (Split-Path -Parent $work) -ne $PSScriptRoot -or (Split-Path -Leaf $work) -notmatch '^qa-sori-[0-9a-f]{32}$' -or (Get-ChildItem -LiteralPath $work -Recurse -Attributes ReparsePoint)){throw 'Unexpected temporary path'}
 for($retry=0;$retry -lt 5;$retry++){
  try {Remove-Item -LiteralPath $work -Recurse -ErrorAction Stop;break}
  catch {if($retry -ge 4){throw};Start-Sleep -Milliseconds 900}
 }
}

