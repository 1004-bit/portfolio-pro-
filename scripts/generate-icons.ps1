Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot
$iconDirectory = Join-Path $projectRoot 'icons'

function New-RoundedRectanglePath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )

  $diameter = $Radius * 2
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-AppIcon {
  param(
    [int]$Size,
    [string]$FileName
  )

  $bitmap = [System.Drawing.Bitmap]::new($Size, $Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#171719'))

  $frameInset = $Size * 0.18
  $framePath = New-RoundedRectanglePath $frameInset $frameInset ($Size - 2 * $frameInset) ($Size - 2 * $frameInset) ($Size * 0.085)
  $framePen = [System.Drawing.Pen]::new([System.Drawing.ColorTranslator]::FromHtml('#7657dc'), [Math]::Max(4, $Size * 0.035))
  $graphics.DrawPath($framePen, $framePath)

  $limeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#d7ef9b'))
  $dotSize = $Size * 0.21
  $graphics.FillEllipse($limeBrush, $Size * 0.66, $Size * 0.12, $dotSize, $dotSize)

  $font = [System.Drawing.Font]::new('Segoe UI Black', $Size * 0.46, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $whiteBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $format = [System.Drawing.StringFormat]::new()
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $graphics.DrawString('J', $font, $whiteBrush, [System.Drawing.RectangleF]::new(0, $Size * 0.035, $Size, $Size), $format)

  $outputPath = Join-Path $iconDirectory $FileName
  $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $format.Dispose()
  $whiteBrush.Dispose()
  $font.Dispose()
  $limeBrush.Dispose()
  $framePen.Dispose()
  $framePath.Dispose()
  $graphics.Dispose()
  $bitmap.Dispose()
}

New-AppIcon -Size 180 -FileName 'apple-touch-icon.png'
New-AppIcon -Size 192 -FileName 'app-icon-192.png'
New-AppIcon -Size 512 -FileName 'app-icon-512.png'
New-AppIcon -Size 32 -FileName 'favicon-32x32.png'

$faviconPngPath = Join-Path $iconDirectory 'favicon-32x32.png'
$faviconPath = Join-Path $projectRoot 'favicon.ico'
$faviconBytes = [System.IO.File]::ReadAllBytes($faviconPngPath)
$stream = [System.IO.File]::Create($faviconPath)
$writer = [System.IO.BinaryWriter]::new($stream)

$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]1)
$writer.Write([byte]32)
$writer.Write([byte]32)
$writer.Write([byte]0)
$writer.Write([byte]0)
$writer.Write([uint16]1)
$writer.Write([uint16]32)
$writer.Write([uint32]$faviconBytes.Length)
$writer.Write([uint32]22)
$writer.Write($faviconBytes)

$writer.Dispose()
$stream.Dispose()

Write-Output 'PWA icons and favicon generated: 32, 180, 192, 512'
