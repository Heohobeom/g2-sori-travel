param([Parameter(Mandatory=$true)][ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$Label)
# Classify the existing 6-field glasses layout. Match a frame to two stable
# reference screens one field at a time, ignoring vertical bounce animation.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$folder=Join-Path $PSScriptRoot $Label
function Get-HudLines([string]$filename) {
  $image=[Drawing.Bitmap]::new($filename)
  $fields=[ordered]@{}
  foreach($box in @(@('page',438,12,116,32),@('priorSpeaker',20,61,44,40),@('priorText',68,61,488,85),@('speaker',20,161,44,40),@('text',68,161,488,85))){
    $name,$x,$y,$w,$h=$box
    $rect=[Drawing.Rectangle]::new($x,$y,$w,$h)
    $data=$image.LockBits($rect,[Drawing.Imaging.ImageLockMode]::ReadOnly,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $lines=[Collections.Generic.HashSet[string]]::new()
    $row=[byte[]]::new(4*$w)
    for($i=0;$i -lt $h;$i++){
      [Runtime.InteropServices.Marshal]::Copy([IntPtr]::Add($data.Scan0,$data.Stride*$i),$row,0,$row.Length)
      $null=$lines.Add([Convert]::ToBase64String($row))
    }
    $image.UnlockBits($data)
    $fields[$name]=$lines
  }
  $image.Dispose()
  return $fields
}
$a=Get-HudLines (Join-Path $folder 'numbers.png')
$b=Get-HudLines (Join-Path $folder 'numbers-previous.png')
$report=foreach($file in Get-ChildItem -LiteralPath $folder -Filter 'transition-*.png'){
  $f=Get-HudLines $file.FullName
  $entry=[ordered]@{file=$file.Name}
  foreach($name in $f.Keys){
    $inA=$f[$name].IsSubsetOf($a[$name])
    $inB=$f[$name].IsSubsetOf($b[$name])
    $entry[$name]=if($inA -eq $inB){'?'}elseif($inA){'2'}else{'3'}
  }
  $pages=@($f.Keys|ForEach-Object {$entry[$_]})
  $entry.kind=if('?' -in $pages){'unclear'}
    elseif($entry.priorSpeaker -ne $entry.priorText -or $entry.speaker -ne $entry.text){'speaker mismatch'}
    elseif($entry.priorText -ne $entry.text){'mixed rows'}
    elseif($entry.page -ne $entry.text){'page mismatch'}
    else{'same content'}
  [pscustomobject]$entry
}
if($report){
  $report|Export-Csv -Path (Join-Path $folder 'transitions.csv') -Encoding utf8 -NoTypeInformation
  $report|Format-Table -AutoSize
}

