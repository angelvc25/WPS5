# Regenera los tres recursos del asistente sin ejecutar electron-builder.
using namespace System.Drawing
using namespace System.Drawing.Drawing2D
using namespace System.Drawing.Imaging
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

function New-Canvas([int]$width, [int]$height) {
  $bmp = [Bitmap]::new($width, $height, [PixelFormat]::Format24bppRgb)
  $g = [Graphics]::FromImage($bmp)
  $g.SmoothingMode = [SmoothingMode]::AntiAlias
  $g.InterpolationMode = [InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [PixelOffsetMode]::HighQuality
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  return @{ Bitmap = $bmp; Graphics = $g }
}

function Add-Halo($g, $x, $y, $width, $height, [Color]$color) {
  $path = [GraphicsPath]::new()
  $path.AddEllipse([float]$x, $y, $width, $height)
  $brush = [PathGradientBrush]::new($path)
  $brush.CenterColor = $color
  $brush.SurroundColors = @([Color]::FromArgb(0, $color))
  $g.FillPath($brush, $path)
  $brush.Dispose()
  $path.Dispose()
}

# Coordenadas en el espacio logico de la plantilla MUI. Se dibuja a 3x
# para que el escalado de Windows conserve los detalles en pantallas HiDPI.
function Write-Sidebar([string]$file, [bool]$uninstall) {
  $canvas = New-Canvas 492 942
  $g = $canvas.Graphics
  $g.ScaleTransform(3, 3)
  $g.Clear([Color]::FromArgb(5, 12, 34))
  $primary = if ($uninstall) { [Color]::FromArgb(102, 78, 224) } else { [Color]::FromArgb(18, 89, 250) }
  Add-Halo $g -155 -155 390 400 ([Color]::FromArgb(155, $primary))
  Add-Halo $g -125 105 380 300 ([Color]::FromArgb(200, $primary))
  Add-Halo $g 40 100 250 230 ([Color]::FromArgb(160, 44, 187, 255))
  Add-Halo $g -135 194 255 165 ([Color]::FromArgb(172, 106, 55, 236))

  $rng = [Random]::new(511)
  for ($i = 0; $i -lt 145; $i++) {
    $x = $rng.Next(164)
    $y = $rng.Next(314)
    $radius = $rng.Next(1, 4) / 3.0
    $dot = [SolidBrush]::new([Color]::FromArgb($rng.Next(38, 166), 200, 225, 255))
    $g.FillEllipse($dot, [float]$x, $y, $radius, $radius)
    $dot.Dispose()
  }

  # Haces de curvas con un borde luminoso y una segunda onda a contraluz.
  for ($i = 0; $i -le 82; $i++) {
    $t = $i / 82.0
    $pen = [Pen]::new([Color]::FromArgb([int](12 + 75 * $t * $t), 124, 216, 255), 0.27)
    $g.DrawBezier($pen, [float]-20, (154 + 74*$t), 62, (355 - 56*$t), 98, (90 + 146*$t), 184, (185 + 58*$t))
    $pen.Dispose()
  }
  for ($i = 0; $i -le 105; $i++) {
    $t = $i / 105.0
    $alpha = [int](13 + 100 * [Math]::Pow(1 - $t, 4))
    $pen = [Pen]::new([Color]::FromArgb($alpha, 182, 234, 255), 0.32)
    $g.DrawBezier($pen, [float]-15, (241 + 95*$t), 55, (167 - 20*$t), 116, (284 - 5*$t), 180, (110 + 115*$t))
    $pen.Dispose()
  }
  Add-Halo $g 99 163 79 52 ([Color]::FromArgb(115, 151, 241, 255))
  $g.DrawImage($whiteLogo, [RectangleF]::new(46, 50, 72, 72))
  $font = [Font]::new('Segoe UI', 23, [FontStyle]::Bold, [GraphicsUnit]::Pixel)
  $format = [StringFormat]::new()
  $format.Alignment = [StringAlignment]::Center
  $g.DrawString('WPS5', $font, [Brushes]::White, [PointF]::new(82, 126), $format)
  $format.Dispose()
  $font.Dispose()
  $g.Dispose()
  $canvas.Bitmap.Save((Join-Path $PSScriptRoot $file), [ImageFormat]::Bmp)
  $canvas.Bitmap.Dispose()
}

$whiteLogo = [Image]::FromFile((Join-Path $PSScriptRoot '..\assets\icons\logoblanco.png'))
try {
  Write-Sidebar 'installerSidebar.bmp' $false
  Write-Sidebar 'uninstallerSidebar.bmp' $true
  $header = New-Canvas 450 171
  $g = $header.Graphics
  $g.ScaleTransform(3, 3)
  $g.Clear([Color]::White)
  $disc = [LinearGradientBrush]::new([Rectangle]::new(31, 9, 39, 39), [Color]::RoyalBlue, [Color]::MidnightBlue, 55.0)
  $g.FillEllipse($disc, 31, 9, 39, 39)
  $disc.Dispose()
  $g.DrawImage($whiteLogo, [RectangleF]::new(37, 15, 26, 26))
  $font = [Font]::new('Segoe UI', 19, [FontStyle]::Bold, [GraphicsUnit]::Pixel)
  $ink = [SolidBrush]::new([Color]::FromArgb(14, 29, 60))
  $g.DrawString('WPS5', $font, $ink, [PointF]::new(74, 15))
  $ink.Dispose()
  $font.Dispose()
  $g.Dispose()
  $header.Bitmap.Save((Join-Path $PSScriptRoot 'installerHeader.bmp'), [ImageFormat]::Bmp)
  $header.Bitmap.Dispose()
} finally {
  $whiteLogo.Dispose()
}
