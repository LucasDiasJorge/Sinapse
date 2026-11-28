<#
.SYNOPSIS
  Mexe numa janela visível da Sinapse, achada pelo título (Title, ou TitleBase64 em UTF-8 para qualquer título).
  Chamado pelo host (host\window.js).
  -Action Raise (o padrão): traz a janela para a frente (a anotação aberta pela frase de ativação). Espera ela aparecer
  por até WaitMs; imprime "raised…" ou "not found".
  -Action Stretch: a janela do app com Width x Height (pixels reais) passa a ter a altura To, sem sair do lugar. O
  Windows não deixa uma janela normal mais alta que a área de todos os monitores juntos; sem a mensagem em que ele
  aplica esse limite (SWP_NOSENDCHANGING), a janela encaixada com a barra do Chrome acima da tela chega à borda de
  baixo. Imprime "stretched <altura>" ou "not found".
  -Action Frame: a janela do app com Width x Height encaixada (Docked 1) fica sem a borda colorida de 1 pixel e com os
  cantos retos, como uma maximizada (a borda sobraria no monitor ao lado); solta (Docked 0), volta ao padrão do
  Windows 11. Imprime "framed…" ou "not found".
#>
param(
  [string]$Title = '',
  [string]$TitleBase64 = '',
  [ValidateSet('Raise', 'Stretch', 'Frame')][string]$Action = 'Raise',
  [int]$WaitMs = 4000,
  [int]$Width = 0,
  [int]$Height = 0,
  [int]$To = 0,
  [int]$Docked = 0
)
$ErrorActionPreference = 'Stop'
if ($TitleBase64) { $Title = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TitleBase64)) }
if (-not $Title) { 'no title'; exit 1 }
if (-not ('SinapseWindow' -as [type])) {
  Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class SinapseWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  delegate bool EnumProc(IntPtr hwnd, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, IntPtr process);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

  // A janela visível com este título; com width e height (> 0), só a desse tamanho (com 2 pixels de folga). Em pixels
  // reais em todos os monitores, mesmo com escalas diferentes (consciente do DPI de cada monitor).
  public static IntPtr Find(string title, int width, int height) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate (IntPtr hwnd, IntPtr data) {
      if (!IsWindowVisible(hwnd)) return true;
      var text = new StringBuilder(1024);
      GetWindowText(hwnd, text, text.Capacity);
      if (text.ToString() != title) return true;
      Rect rect;
      if (width > 0 && (!GetWindowRect(hwnd, out rect) || Math.Abs(rect.Right - rect.Left - width) > 2 || Math.Abs(rect.Bottom - rect.Top - height) > 2)) return true;
      found = hwnd;
      return false;
    }, IntPtr.Zero);
    return found;
  }

  public static string Stretch(IntPtr hwnd, int to) {
    Rect rect;
    GetWindowRect(hwnd, out rect);
    // Sem mover, sem mudar a ordem nem ativar, e sem WM_WINDOWPOSCHANGING (é nela que o Windows aplica o limite).
    const uint flags = 0x0002 | 0x0004 | 0x0010 | 0x0200 | 0x0400;
    SetWindowPos(hwnd, IntPtr.Zero, 0, 0, rect.Right - rect.Left, to, flags);
    GetWindowRect(hwnd, out rect);
    return "stretched " + (rect.Bottom - rect.Top);
  }

  // Encaixada: sem a borda (DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE) e com os cantos retos (DWMWA_WINDOW_CORNER_PREFERENCE
  // = DWMWCP_DONOTROUND). Solta: DWMWA_COLOR_DEFAULT e DWMWCP_DEFAULT.
  public static string Frame(IntPtr hwnd, bool docked) {
    int border = docked ? unchecked((int)0xFFFFFFFE) : unchecked((int)0xFFFFFFFF);
    int corners = docked ? 1 : 0;
    int a = DwmSetWindowAttribute(hwnd, 34, ref border, 4);
    int b = DwmSetWindowAttribute(hwnd, 33, ref corners, 4);
    return a == 0 && b == 0 ? "framed" : string.Format("framed (DWM {0:X8} {1:X8})", a, b);
  }

  public static string Raise(IntPtr hwnd) {
    const uint keep = 0x0001 | 0x0002 | 0x0010; // sem mudar tamanho e posição, sem ativar
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
    // Na frente de todas (por cima de tudo e de volta), mesmo se o Windows não deixar ativá-la.
    SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, keep);
    SetWindowPos(hwnd, new IntPtr(-2), 0, 0, 0, 0, keep);
    if (GetForegroundWindow() == hwnd) return "raised (active)";
    uint foreground = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    uint self = GetCurrentThreadId();
    bool attached = foreground != 0 && foreground != self && AttachThreadInput(self, foreground, true);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    if (attached) AttachThreadInput(self, foreground, false);
    if (GetForegroundWindow() != hwnd) {
      // O Windows libera a troca da janela ativa depois de um Alt.
      keybd_event(0x12, 0, 0, UIntPtr.Zero);
      keybd_event(0x12, 0, 2, UIntPtr.Zero);
      SetForegroundWindow(hwnd);
    }
    return GetForegroundWindow() == hwnd ? "raised (active)" : "raised (on top)";
  }
}
"@
}
if ($Action -ne 'Raise') {
  if ($Width -le 0 -or $Height -le 0 -or ($Action -eq 'Stretch' -and $To -le $Height)) { 'invalid size'; exit 1 }
  $hwnd = [SinapseWindow]::Find($Title, $Width, $Height)
  if ($hwnd -eq [IntPtr]::Zero) { 'not found'; exit 1 }
  if ($Action -eq 'Stretch') { [SinapseWindow]::Stretch($hwnd, $To) } else { [SinapseWindow]::Frame($hwnd, $Docked -ne 0) }
  exit 0
}
$deadline = (Get-Date).AddMilliseconds($WaitMs)
do {
  $hwnd = [SinapseWindow]::Find($Title, 0, 0)
  if ($hwnd -ne [IntPtr]::Zero) {
    [SinapseWindow]::Raise($hwnd)
    exit 0
  }
  Start-Sleep -Milliseconds 150
} while ((Get-Date) -lt $deadline)
'not found'
exit 1