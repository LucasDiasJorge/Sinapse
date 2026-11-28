// Barra de estudo da Sinapse: uma faixa fina presa no topo (ou embaixo) da tela principal, como uma barra de tarefas.
// Ela se registra no Windows como AppBar, então as janelas maximizadas não a cobrem. Mostra os tópicos de estudo, o foco
// em andamento e a hora, sem barra de título nem botões de janela; o botão direito abre o menu (mover, abrir com o
// Windows, fechar). Os dados vêm da Sinapse aberta, pelo host local, num pipe nomeado (host/bar.js). Com a Sinapse
// fechada, a barra mostra a hora e os últimos tópicos, e um clique abre o app com o comando do atalho
// (EstudotecaBarra.json, gravado pelo install.ps1).
// O EstudotecaBarra.ps1 compila este arquivo na memória, no Windows PowerShell (por isso C# 5), e chama Program.Main: um
// .exe compilado nesta máquina não roda com o Smart App Control do Windows ligado.
// Argumentos: --home <pasta desktop>; --close fecha a barra aberta; --pipe <nome> e --data <pasta> são para testes.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Microsoft.Win32;

namespace Estudoteca
{
    public static class Program
    {
        public static void Main(string[] args)
        {
            var options = new List<string>(args);
            string pipe = Option(options, "--pipe");
            // Uma barra por usuário; a de teste (com --pipe) não se confunde com a de verdade.
            string suffix = pipe == null ? "" : "-" + pipe;
            string closeEvent = "Local\\EstudotecaBarraFechar" + suffix;
            if (options.Contains("--close"))
            {
                EventWaitHandle signal;
                if (EventWaitHandle.TryOpenExisting(closeEvent, out signal)) using (signal) signal.Set();
                return;
            }
            bool created;
            using (new Mutex(true, "Local\\EstudotecaBarra" + suffix, out created))
            {
                if (!created) return;
                var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                var bar = new BarWindow(Option(options, "--home") ?? Environment.CurrentDirectory, pipe, Option(options, "--data"), closeEvent);
                // Um erro não pode deixar a faixa da barra reservada na tela: o registro sai antes de o processo cair.
                app.DispatcherUnhandledException += (s, e) => bar.RemoveAppBar();
                AppDomain.CurrentDomain.UnhandledException += (s, e) => bar.RemoveAppBar();
                app.Run(bar);
            }
        }

        static string Option(List<string> args, string name)
        {
            int index = args.IndexOf(name);
            return index >= 0 && index + 1 < args.Count ? args[index + 1] : null;
        }
    }

    static class Native
    {
        public const int ABM_NEW = 0, ABM_REMOVE = 1, ABM_QUERYPOS = 2, ABM_SETPOS = 3, ABM_ACTIVATE = 6, ABM_WINDOWPOSCHANGED = 9;
        public const int ABN_POSCHANGED = 1, ABN_FULLSCREENAPP = 2;
        public const int ABE_TOP = 1, ABE_BOTTOM = 3;
        public const int GWL_EXSTYLE = -20, WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000;
        public const int WM_ACTIVATE = 0x0006, WM_SETTINGCHANGE = 0x001A, WM_WINDOWPOSCHANGED = 0x0047, WM_DISPLAYCHANGE = 0x007E;
        public const int WM_DPICHANGED = 0x02E0, WM_DWMCOLORIZATIONCOLORCHANGED = 0x0320;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int left, top, right, bottom; }

        [StructLayout(LayoutKind.Sequential)]
        public struct APPBARDATA { public int cbSize; public IntPtr hWnd; public int uCallbackMessage; public int uEdge; public RECT rc; public IntPtr lParam; }

        [StructLayout(LayoutKind.Sequential)]
        public struct AccentPolicy { public int AccentState; public int AccentFlags; public uint GradientColor; public int AnimationId; }

        [StructLayout(LayoutKind.Sequential)]
        public struct CompositionData { public int Attribute; public IntPtr Data; public int SizeOfData; }

        [DllImport("shell32.dll")] public static extern IntPtr SHAppBarMessage(int message, ref APPBARDATA data);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hwnd, int index);
        [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hwnd, int index, int value);
        [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int processId);
        [DllImport("user32.dll")] public static extern int SetWindowCompositionAttribute(IntPtr hwnd, ref CompositionData data);
        [DllImport("kernel32.dll")] public static extern bool SetProcessWorkingSetSize(IntPtr process, IntPtr minimum, IntPtr maximum);
    }

    class Topic
    {
        public string Id, Title, Group, Meta, Href, Color;
        public bool Focusable, Active;
    }

    class Session
    {
        public string ItemId, Title, Phase;
        public bool Paused;
        public double EndsAt, RemainingMs, TotalMs;
    }

    public class BarWindow : Window
    {
        const double BarHeight = 28;
        const double PillHeight = 22;
        const double RingSize = 14;
        const string PersonalizeKey = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string RunValue = "EstudotecaBarra";
        const string PlayGlyph = "\uE768", PauseGlyph = "\uE769", StopGlyph = "\uE71A";
        static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        static readonly CultureInfo Br = new CultureInfo("pt-BR");
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
        static readonly FontFamily UiFont = new FontFamily("Segoe UI Variable Text, Segoe UI");
        static readonly FontFamily IconFont = new FontFamily("Segoe Fluent Icons, Segoe MDL2 Assets");
        // Só links internos da Sinapse entram na linha de comando que abre o app.
        static readonly Regex SafeHref = new Regex(@"^#/[\w\-./%?=&]{0,300}$");

        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        readonly string home, pipeName, dataDir, closeEvent;
        readonly Dictionary<string, object> config;
        readonly DispatcherTimer repaint;

        IntPtr hwnd;
        int callbackMessage, taskbarCreated;
        bool registered, placing, connected;
        volatile bool closing;
        int edge = Native.ABE_TOP;
        double scale = 1;
        List<Topic> topics = new List<Topic>();
        Session focus;
        int focusMinutes = 25;
        // A cor de destaque escolhida na Sinapse (#rrggbb); vazia, a do Windows.
        string customAccent = "";

        bool light, glass;
        Color backColor, textColor, dimColor, lineColor, hoverColor, pressColor, chipColor, islandColor, menuColor, accentColor, onAccentColor, okColor;
        Brush backBrush, textBrush, dimBrush, lineBrush, chipBrush, islandBrush, accentBrush, okBrush;
        Style pillStyle;
        WrapPanel topicsPanel;
        StackPanel focusPanel;
        TextBlock timeText, dateText, countText;
        System.Windows.Shapes.Path ring;
        Rectangle progress;

        public BarWindow(string homeDir, string pipe, string data, string closeEventName)
        {
            home = homeDir;
            pipeName = pipe ?? "estudoteca-barra-" + Environment.UserName;
            dataDir = data ?? System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Estudoteca");
            closeEvent = closeEventName;
            config = ReadJson(System.IO.Path.Combine(home, "EstudotecaBarra.json")) ?? new Dictionary<string, object>();
            Title = "Barra de estudo · Sinapse";
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            ShowInTaskbar = false;
            ShowActivated = false;
            Topmost = true;
            Left = 0;
            Top = 0;
            Width = SystemParameters.PrimaryScreenWidth;
            Height = BarHeight;
            FontFamily = UiFont;
            FontSize = 12;
            UseLayoutRounding = true;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);

            var saved = ReadJson(StateFile);
            if (saved != null)
            {
                if (Str(saved, "edge") == "bottom") edge = Native.ABE_BOTTOM;
                ParseState(saved, false);
            }
            Paint();
            SourceInitialized += OnSourceInitialized;
            Closing += (s, e) => { closing = true; RemoveAppBar(); };

            // Tema, transparência ou cor de ênfase trocados no Windows: a barra se redesenha com as cores novas.
            repaint = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(500) };
            repaint.Tick += (s, e) => { repaint.Stop(); Paint(); };
            var clock = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
            clock.Tick += (s, e) => Tick();
            clock.Start();
            // Aberta a barra, devolve ao Windows a memória que só a compilação e a abertura usaram.
            var trim = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3) };
            trim.Tick += (s, e) =>
            {
                trim.Stop();
                GC.Collect();
                GC.WaitForPendingFinalizers();
                GC.Collect();
                Native.SetProcessWorkingSetSize(Process.GetCurrentProcess().Handle, (IntPtr)(-1), (IntPtr)(-1));
            };
            trim.Start();
            StartThread(ReadLoop);
            StartThread(WaitForClose);
        }

        static void StartThread(ThreadStart work)
        {
            new Thread(work) { IsBackground = true }.Start();
        }

        string StateFile { get { return System.IO.Path.Combine(dataDir, "barra.json"); } }

        // ---------- cores ----------

        void LoadPalette()
        {
            light = ReadDword(PersonalizeKey, "AppsUseLightTheme", 0) == 1;
            glass = ReadDword(PersonalizeKey, "EnableTransparency", 1) != 0;
            var surface = light ? Color.FromRgb(0xF3, 0xF3, 0xF5) : Color.FromRgb(0x1A, 0x1A, 0x1D);
            // Translúcida, com o desfoque do que está atrás, mas densa: com o app encaixado, a barra de título dele fica
            // logo atrás e não pode aparecer. Sólida se a transparência do Windows estiver desligada.
            backColor = Color.FromArgb(glass ? (byte)(light ? 0xD6 : 0xCC) : (byte)0xFF, surface.R, surface.G, surface.B);
            textColor = light ? Color.FromRgb(0x1C, 0x1C, 0x1E) : Color.FromRgb(0xF2, 0xF2, 0xF5);
            dimColor = light ? Color.FromRgb(0x5E, 0x5E, 0x66) : Color.FromRgb(0xA1, 0xA1, 0xA8);
            lineColor = light ? Color.FromArgb(0x1F, 0, 0, 0) : Color.FromArgb(0x22, 0xFF, 0xFF, 0xFF);
            hoverColor = light ? Color.FromArgb(0x14, 0, 0, 0) : Color.FromArgb(0x1C, 0xFF, 0xFF, 0xFF);
            pressColor = light ? Color.FromArgb(0x22, 0, 0, 0) : Color.FromArgb(0x2C, 0xFF, 0xFF, 0xFF);
            chipColor = light ? Color.FromArgb(0x12, 0, 0, 0) : Color.FromArgb(0x18, 0xFF, 0xFF, 0xFF);
            islandColor = light ? Color.FromArgb(0x0C, 0, 0, 0) : Color.FromArgb(0x10, 0xFF, 0xFF, 0xFF);
            menuColor = light ? Color.FromArgb(0xF7, 0xFA, 0xFA, 0xFC) : Color.FromArgb(0xF5, 0x2A, 0x2A, 0x2E);
            okColor = light ? Color.FromRgb(0x24, 0x8A, 0x3D) : Color.FromRgb(0x30, 0xD1, 0x58);
            accentColor = AccentFill(surface);
            onAccentColor = Contrast(Colors.White, accentColor) >= Math.Min(4.5, Contrast(Colors.Black, accentColor)) ? Colors.White : Colors.Black;
            backBrush = Solid(backColor);
            textBrush = Solid(textColor);
            dimBrush = Solid(dimColor);
            lineBrush = Solid(lineColor);
            chipBrush = Solid(chipColor);
            islandBrush = Solid(islandColor);
            accentBrush = Solid(accentColor);
            okBrush = Solid(okColor);
        }

        /**
         * A cor de ênfase (a escolhida na Sinapse ou a do Windows, como na extensão); no tema escuro, um tom mais claro da
         * paleta se ela sumir no fundo.
         */
        Color AccentFill(Color surface)
        {
            Color[] palette = customAccent != "" ? PaletteFrom(customAccent) : AccentPalette();
            if (palette == null) return AccentColorValue();
            int index = 3;
            while (!light && index > 0 && Contrast(palette[index], surface) < 2.5) index--;
            return palette[index];
        }

        /** AccentPalette: 8 cores RGBA, do tom mais claro ao mais escuro, com a cor escolhida no índice 3. */
        static Color[] AccentPalette()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Accent"))
                {
                    var bytes = key == null ? null : key.GetValue("AccentPalette") as byte[];
                    if (bytes == null || bytes.Length < 28) return null;
                    var colors = new Color[7];
                    for (int i = 0; i < 7; i++) colors[i] = Color.FromRgb(bytes[i * 4], bytes[i * 4 + 1], bytes[i * 4 + 2]);
                    return colors;
                }
            }
            catch (Exception)
            {
                return null;
            }
        }

        /** A paleta de 7 tons de uma cor, como o paletteFrom do lib/accent.js: 3 mais claros, a cor e 3 mais escuros. */
        static Color[] PaletteFrom(string hex)
        {
            var color = (Color)ColorConverter.ConvertFromString(hex);
            Func<Color, double, Color> mix = (target, amount) => Color.FromRgb(
                (byte)Math.Round(color.R + (target.R - color.R) * amount),
                (byte)Math.Round(color.G + (target.G - color.G) * amount),
                (byte)Math.Round(color.B + (target.B - color.B) * amount));
            return new[] { mix(Colors.White, 0.6), mix(Colors.White, 0.4), mix(Colors.White, 0.2), color, mix(Colors.Black, 0.15), mix(Colors.Black, 0.4), mix(Colors.Black, 0.65) };
        }

        static Color AccentColorValue()
        {
            // 0xAABBGGRR; sem o valor, o azul padrão do Windows.
            uint abgr = unchecked((uint)ReadDword(@"Software\Microsoft\Windows\DWM", "AccentColor", unchecked((int)0xFFD47800u)));
            return Color.FromRgb((byte)abgr, (byte)(abgr >> 8), (byte)(abgr >> 16));
        }

        static double Luminance(Color color)
        {
            Func<byte, double> linear = value =>
            {
                double c = value / 255.0;
                return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * linear(color.R) + 0.7152 * linear(color.G) + 0.0722 * linear(color.B);
        }

        static double Contrast(Color a, Color b)
        {
            double x = Luminance(a), y = Luminance(b);
            return (Math.Max(x, y) + 0.05) / (Math.Min(x, y) + 0.05);
        }

        static SolidColorBrush Solid(Color color)
        {
            var brush = new SolidColorBrush(color);
            brush.Freeze();
            return brush;
        }

        static int ReadDword(string key, string name, int fallback)
        {
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(key))
                {
                    object value = k == null ? null : k.GetValue(name);
                    return value is int ? (int)value : fallback;
                }
            }
            catch (Exception)
            {
                return fallback;
            }
        }

        /** Botões em pílula, menus e dicas no mesmo estilo discreto, com as cores do tema. */
        ResourceDictionary Styles()
        {
            const string xaml = @"<ResourceDictionary xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'>
  <Style x:Key='Pill' TargetType='Button'>
    <Setter Property='OverridesDefaultStyle' Value='True'/>
    <Setter Property='Focusable' Value='False'/>
    <Setter Property='Cursor' Value='Hand'/>
    <Setter Property='Foreground' Value='$text'/>
    <Setter Property='Background' Value='Transparent'/>
    <Setter Property='Height' Value='22'/>
    <Setter Property='Padding' Value='9,0'/>
    <Setter Property='Margin' Value='1,0'/>
    <Setter Property='VerticalAlignment' Value='Center'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='Button'>
          <Border x:Name='Back' Background='{TemplateBinding Background}' CornerRadius='4' Padding='{TemplateBinding Padding}'>
            <ContentPresenter VerticalAlignment='Center'/>
          </Border>
          <ControlTemplate.Triggers>
            <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='Back' Property='Background' Value='$hover'/></Trigger>
            <Trigger Property='IsPressed' Value='True'><Setter TargetName='Back' Property='Background' Value='$press'/></Trigger>
          </ControlTemplate.Triggers>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
  <Style TargetType='ContextMenu'>
    <Setter Property='OverridesDefaultStyle' Value='True'/>
    <Setter Property='HasDropShadow' Value='False'/>
    <Setter Property='FontFamily' Value='Segoe UI Variable Text, Segoe UI'/>
    <Setter Property='FontSize' Value='12.5'/>
    <Setter Property='Foreground' Value='$text'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='ContextMenu'>
          <Border Background='$menu' BorderBrush='$line' BorderThickness='1' CornerRadius='8' Padding='4' Margin='0,0,12,12'>
            <Border.Effect><DropShadowEffect BlurRadius='16' ShadowDepth='3' Opacity='0.28'/></Border.Effect>
            <StackPanel IsItemsHost='True' KeyboardNavigation.DirectionalNavigation='Cycle'/>
          </Border>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
  <Style TargetType='MenuItem'>
    <Setter Property='OverridesDefaultStyle' Value='True'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='MenuItem'>
          <Border x:Name='Row' Background='Transparent' CornerRadius='5' Padding='6,5,18,5' MinWidth='190'>
            <DockPanel>
              <TextBlock x:Name='Check' DockPanel.Dock='Left' Width='20' Text='&#x2713;' Visibility='Hidden' VerticalAlignment='Center'/>
              <ContentPresenter ContentSource='Header' RecognizesAccessKey='True' VerticalAlignment='Center'/>
            </DockPanel>
          </Border>
          <ControlTemplate.Triggers>
            <Trigger Property='IsHighlighted' Value='True'>
              <Setter TargetName='Row' Property='Background' Value='$accent'/>
              <Setter Property='Foreground' Value='$onAccent'/>
            </Trigger>
            <Trigger Property='IsChecked' Value='True'><Setter TargetName='Check' Property='Visibility' Value='Visible'/></Trigger>
            <Trigger Property='IsEnabled' Value='False'><Setter Property='Opacity' Value='0.45'/></Trigger>
          </ControlTemplate.Triggers>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
  <Style x:Key='{x:Static MenuItem.SeparatorStyleKey}' TargetType='Separator'>
    <Setter Property='OverridesDefaultStyle' Value='True'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='Separator'><Border Height='1' Margin='8,4' Background='$line'/></ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
  <Style TargetType='ToolTip'>
    <Setter Property='OverridesDefaultStyle' Value='True'/>
    <Setter Property='HasDropShadow' Value='False'/>
    <Setter Property='FontFamily' Value='Segoe UI Variable Text, Segoe UI'/>
    <Setter Property='FontSize' Value='12'/>
    <Setter Property='Foreground' Value='$text'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='ToolTip'>
          <Border Background='$menu' BorderBrush='$line' BorderThickness='1' CornerRadius='6' Padding='9,6'><ContentPresenter/></Border>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
</ResourceDictionary>";
            string filled = xaml.Replace("$onAccent", onAccentColor.ToString()).Replace("$accent", accentColor.ToString()).Replace("$text", textColor.ToString())
                .Replace("$hover", hoverColor.ToString()).Replace("$press", pressColor.ToString()).Replace("$menu", menuColor.ToString()).Replace("$line", lineColor.ToString());
            return (ResourceDictionary)XamlReader.Parse(filled);
        }

        // ---------- desenho ----------

        /** Cores do Windows lidas de novo e a barra redesenhada com elas. */
        void Paint()
        {
            LoadPalette();
            var styles = Styles();
            Application.Current.Resources = styles;
            pillStyle = (Style)styles["Pill"];
            Content = BuildUi();
            Render();
            if (hwnd != IntPtr.Zero) EnableBlur(glass);
        }

        static TextBlock Caption(string value, Brush brush, FontWeight weight)
        {
            var caption = new TextBlock { Text = value, FontWeight = weight, VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis };
            if (brush != null) caption.Foreground = brush;
            return caption;
        }

        static TextBlock Glyph(string glyph)
        {
            return new TextBlock { Text = glyph, FontFamily = IconFont, FontSize = 10, VerticalAlignment = VerticalAlignment.Center };
        }

        Button Pill(object content, string name, string tip, Action click)
        {
            var button = new Button { Content = content, Style = pillStyle, ToolTip = tip ?? name };
            AutomationProperties.SetName(button, name);
            button.Click += (s, e) => click();
            return button;
        }

        UIElement Divider()
        {
            return new Rectangle { Width = 1, Height = 12, Fill = lineBrush, Margin = new Thickness(7, 5, 7, 5), VerticalAlignment = VerticalAlignment.Center };
        }

        object Logo()
        {
            string file = System.IO.Path.GetFullPath(System.IO.Path.Combine(home, @"..\extension\icons\icon32.png"));
            if (!File.Exists(file)) return Caption("Sinapse", null, FontWeights.SemiBold);
            var image = new BitmapImage();
            image.BeginInit();
            image.UriSource = new Uri(file);
            image.CacheOption = BitmapCacheOption.OnLoad;
            image.EndInit();
            var logo = new Image { Source = image, Width = 16, Height = 16 };
            RenderOptions.SetBitmapScalingMode(logo, BitmapScalingMode.HighQuality);
            return logo;
        }

        UIElement BuildUi()
        {
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            // Esquerda: o logo (abre a Sinapse) e os tópicos. Os que não cabem vão para uma segunda linha, cortada.
            var left = new DockPanel { Margin = new Thickness(6, 0, 16, 0), VerticalAlignment = VerticalAlignment.Center };
            var logo = Pill(Logo(), "Abrir a Sinapse", null, () => Run("app", null));
            logo.Padding = new Thickness(5, 0, 5, 0);
            DockPanel.SetDock(logo, Dock.Left);
            left.Children.Add(logo);
            topicsPanel = new WrapPanel { Height = PillHeight, ClipToBounds = true, Margin = new Thickness(4, 0, 0, 0) };
            left.Children.Add(topicsPanel);
            grid.Children.Add(left);

            // Centro: uma ilha com o foco em andamento (anel de progresso, contagem e controles), ou o botão de começar um.
            // Cantos pequenos, como os controles do Windows 11.
            focusPanel = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            var island = new Border
            {
                Child = focusPanel,
                Height = PillHeight + 2,
                Padding = new Thickness(2, 0, 2, 0),
                CornerRadius = new CornerRadius(6),
                Background = islandBrush,
                BorderBrush = lineBrush,
                BorderThickness = new Thickness(1),
                VerticalAlignment = VerticalAlignment.Center,
            };
            Grid.SetColumn(island, 1);
            grid.Children.Add(island);

            // Direita: data e hora.
            var right = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(16, 0, 14, 0) };
            dateText = Caption("", dimBrush, FontWeights.Normal);
            dateText.Margin = new Thickness(0, 0, 9, 0);
            timeText = Caption("", textBrush, FontWeights.SemiBold);
            timeText.FontSize = 12.5;
            System.Windows.Documents.Typography.SetNumeralAlignment(timeText, FontNumeralAlignment.Tabular);
            right.Children.Add(dateText);
            right.Children.Add(timeText);
            Grid.SetColumn(right, 2);
            grid.Children.Add(right);

            // O progresso do foco: uma linha fina na borda, de ponta a ponta da tela.
            progress = new Rectangle { Height = 2, Width = 0, HorizontalAlignment = HorizontalAlignment.Left, IsHitTestVisible = false, Opacity = 0.9 };
            Grid.SetColumnSpan(progress, 3);
            grid.Children.Add(progress);

            bool top = edge == Native.ABE_TOP;
            progress.VerticalAlignment = top ? VerticalAlignment.Bottom : VerticalAlignment.Top;
            return new Border
            {
                Background = backBrush,
                BorderBrush = lineBrush,
                BorderThickness = top ? new Thickness(0, 0, 0, 1) : new Thickness(0, 1, 0, 0),
                Child = grid,
                ContextMenu = BarMenu(),
            };
        }

        static MenuItem MenuEntry(string header, Action click)
        {
            var item = new MenuItem { Header = header };
            item.Click += (s, e) => click();
            return item;
        }

        ContextMenu BarMenu()
        {
            var menu = new ContextMenu();
            menu.Items.Add(MenuEntry("Abrir a Sinapse", () => Run("app", null)));
            menu.Items.Add(new Separator());
            var move = MenuEntry("", ToggleEdge);
            menu.Items.Add(move);
            var startup = new MenuItem { Header = "Abrir com o Windows", IsCheckable = true, IsEnabled = StartCommand != "" };
            startup.Click += (s, e) => Autostart = startup.IsChecked;
            menu.Items.Add(startup);
            menu.Items.Add(new Separator());
            menu.Items.Add(MenuEntry("Fechar a barra", Close));
            menu.Opened += (s, e) =>
            {
                move.Header = edge == Native.ABE_TOP ? "Mover para baixo" : "Mover para o topo";
                startup.IsChecked = Autostart;
            };
            return menu;
        }

        ContextMenu TopicMenu(Topic topic)
        {
            var menu = new ContextMenu();
            menu.Items.Add(MenuEntry("Abrir na Sinapse", () => Run("open", topic.Id)));
            if (topic.Focusable) menu.Items.Add(MenuEntry("Focar " + focusMinutes + " min neste", () => Run("focus", topic.Id)));
            return menu;
        }

        /** A cor da área do tópico (#rrggbb), para a bolinha do chip; sem ela, um cinza discreto. */
        Brush TopicColor(Topic topic)
        {
            try
            {
                if (topic.Color != null && Regex.IsMatch(topic.Color, "^#[0-9a-fA-F]{6}$")) return Solid((Color)ColorConverter.ConvertFromString(topic.Color));
            }
            catch (Exception)
            {
                // cor ilegível: cinza
            }
            return dimBrush;
        }

        void Render()
        {
            topicsPanel.Children.Clear();
            string group = null;
            foreach (var topic in topics)
            {
                var current = topic;
                if (group != null && current.Group != group) topicsPanel.Children.Add(Divider());
                group = current.Group;
                bool active = current.Active && connected;
                var chip = new StackPanel { Orientation = Orientation.Horizontal };
                chip.Children.Add(new Ellipse { Width = 6, Height = 6, Fill = TopicColor(current), Margin = new Thickness(0, 1, 7, 0), VerticalAlignment = VerticalAlignment.Center });
                var title = Caption(current.Title, null, active ? FontWeights.SemiBold : FontWeights.Normal);
                title.MaxWidth = 210;
                chip.Children.Add(title);
                string tip = current.Title + "\n" + current.Group + (current.Meta == "" ? "" : " · " + current.Meta);
                var pill = Pill(chip, current.Title, tip, () => Run("open", current.Id));
                if (active) pill.Background = chipBrush;
                // Com a Sinapse fechada, os tópicos são os da última vez: mais apagados, e o clique abre o app.
                pill.Opacity = connected ? 1 : 0.6;
                pill.ContextMenu = TopicMenu(current);
                topicsPanel.Children.Add(pill);
            }

            focusPanel.Children.Clear();
            countText = null;
            ring = null;
            var session = connected ? focus : null;
            if (session != null)
            {
                Brush color = session.Phase == "break" ? okBrush : accentBrush;
                // Anel: o trilho apagado e, por cima, o arco do tempo já passado.
                var dial = new Grid { Width = RingSize, Height = RingSize, Margin = new Thickness(6, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center, Opacity = session.Paused ? 0.5 : 1 };
                dial.Children.Add(new Ellipse { Stroke = lineBrush, StrokeThickness = 2 });
                ring = new System.Windows.Shapes.Path { Stroke = color, StrokeThickness = 2, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round };
                dial.Children.Add(ring);
                focusPanel.Children.Add(dial);
                countText = Caption("", textBrush, FontWeights.SemiBold);
                countText.FontSize = 12.5;
                countText.Margin = new Thickness(0, 0, 2, 0);
                System.Windows.Documents.Typography.SetNumeralAlignment(countText, FontNumeralAlignment.Tabular);
                focusPanel.Children.Add(countText);
                var title = Caption((session.Phase == "break" ? "Pausa · " : "") + session.Title, dimBrush, FontWeights.Normal);
                title.MaxWidth = 340;
                var open = Pill(title, session.Title, "Abrir na Sinapse", () => Run("open", session.ItemId));
                open.Height = PillHeight - 2;
                focusPanel.Children.Add(open);
                foreach (var control in new[] { Pill(Glyph(session.Paused ? PlayGlyph : PauseGlyph), session.Paused ? "Retomar" : "Pausar", null, () => Run("pause", null)), Pill(Glyph(StopGlyph), "Encerrar o foco", null, () => Run("stop", null)) })
                {
                    control.Height = PillHeight - 2;
                    control.Width = PillHeight;
                    control.Padding = new Thickness(0);
                    control.HorizontalContentAlignment = HorizontalAlignment.Center;
                    focusPanel.Children.Add(control);
                }
                progress.Fill = color;
            }
            else
            {
                var first = topics.Find(t => t.Focusable);
                var start = new StackPanel { Orientation = Orientation.Horizontal };
                var play = Glyph(PlayGlyph);
                play.FontSize = 9;
                play.Foreground = accentBrush;
                play.Margin = new Thickness(0, 1, 7, 0);
                start.Children.Add(play);
                start.Children.Add(Caption("Foco " + focusMinutes + " min", null, FontWeights.Normal));
                string tip = first != null ? "Focar " + focusMinutes + " min em " + first.Title : "Abrir a Sinapse";
                var button = Pill(start, "Foco " + focusMinutes + " min", tip, () => Run("focus", first != null ? first.Id : null));
                button.Height = PillHeight - 2;
                button.Padding = new Thickness(10, 0, 11, 0);
                focusPanel.Children.Add(button);
            }
            Tick();
        }

        /** O arco do anel: a fração do foco que já passou, a partir do topo, no sentido do relógio. */
        static Geometry Arc(double fraction)
        {
            double radius = (RingSize - 2) / 2, center = RingSize / 2;
            if (fraction <= 0.002) return Geometry.Empty;
            if (fraction >= 0.998) return new EllipseGeometry(new Point(center, center), radius, radius);
            double angle = fraction * 2 * Math.PI;
            var figure = new PathFigure { StartPoint = new Point(center, center - radius), IsClosed = false };
            figure.Segments.Add(new ArcSegment(new Point(center + radius * Math.Sin(angle), center - radius * Math.Cos(angle)), new Size(radius, radius), 0, fraction > 0.5, SweepDirection.Clockwise, true));
            var geometry = new PathGeometry();
            geometry.Figures.Add(figure);
            return geometry;
        }

        /** O que muda sozinho: a hora, a contagem do foco, o anel e a linha de progresso. */
        void Tick()
        {
            var now = DateTime.Now;
            timeText.Text = now.ToString("HH:mm", Br);
            dateText.Text = now.ToString("dddd, d 'de' MMMM", Br).Replace("-feira", "");
            var session = focus;
            if (countText == null || session == null)
            {
                progress.Width = 0;
                return;
            }
            double left = session.Paused ? session.RemainingMs : session.EndsAt - (DateTime.UtcNow - Epoch).TotalMilliseconds;
            var span = TimeSpan.FromSeconds(Math.Ceiling(Math.Max(0, left) / 1000));
            countText.Text = span.TotalHours >= 1 ? span.ToString(@"h\:mm\:ss") : span.ToString(@"mm\:ss");
            double total = session.TotalMs > 0 ? session.TotalMs : 1;
            double done = Math.Max(0, Math.Min(1, 1 - left / total));
            if (ring != null) ring.Data = Arc(done);
            progress.Width = ActualWidth * done;
        }

        // ---------- estado ----------

        void ParseState(Dictionary<string, object> data, bool live)
        {
            focusMinutes = (int)Number(Get(data, "focusMinutes"), focusMinutes);
            string accent = Str(data, "accent");
            customAccent = Regex.IsMatch(accent, "^#[0-9a-fA-F]{6}$") ? accent : "";
            var list = new List<Topic>();
            var raw = Get(data, "topics") as IEnumerable;
            if (raw != null && !(raw is string))
            {
                foreach (var entry in raw)
                {
                    var t = entry as Dictionary<string, object>;
                    if (t == null || Str(t, "id") == "") continue;
                    list.Add(new Topic { Id = Str(t, "id"), Title = Str(t, "title"), Group = Str(t, "group"), Meta = Str(t, "meta"), Href = Str(t, "href"), Color = Str(t, "color"), Focusable = Bool(t, "focusable"), Active = live && Bool(t, "active") });
                }
            }
            topics = list;
            var f = live ? Get(data, "focus") as Dictionary<string, object> : null;
            focus = f == null ? null : new Session
            {
                ItemId = Str(f, "itemId"),
                Title = Str(f, "title"),
                Phase = Str(f, "phase"),
                Paused = Bool(f, "paused"),
                EndsAt = Number(Get(f, "endsAt"), 0),
                RemainingMs = Number(Get(f, "remainingMs"), 0),
                TotalMs = Number(Get(f, "totalMs"), 0),
            };
        }

        /** Guarda a borda e os últimos tópicos, para a barra abrir com eles mesmo com a Sinapse fechada. */
        void Save()
        {
            try
            {
                var list = new List<object>();
                foreach (var t in topics)
                {
                    var entry = new Dictionary<string, object>();
                    entry["id"] = t.Id;
                    entry["title"] = t.Title;
                    entry["group"] = t.Group;
                    entry["meta"] = t.Meta;
                    entry["href"] = t.Href;
                    entry["color"] = t.Color;
                    entry["focusable"] = t.Focusable;
                    list.Add(entry);
                }
                var data = new Dictionary<string, object>();
                data["edge"] = edge == Native.ABE_TOP ? "top" : "bottom";
                data["focusMinutes"] = focusMinutes;
                data["accent"] = customAccent;
                data["topics"] = list;
                Directory.CreateDirectory(dataDir);
                File.WriteAllText(StateFile, json.Serialize(data), Utf8);
            }
            catch (Exception)
            {
                // Sem onde guardar: na próxima vez, a barra abre sem os últimos tópicos.
            }
        }

        void OnLine(string row)
        {
            Dictionary<string, object> data;
            try
            {
                data = json.DeserializeObject(row) as Dictionary<string, object>;
            }
            catch (Exception)
            {
                return;
            }
            if (data == null || Str(data, "type") != "state") return;
            string accent = customAccent;
            ParseState(data, true);
            Save();
            // Outra cor de destaque escolhida na Sinapse: refaz as cores (o Paint também desenha).
            if (accent != customAccent) Paint();
            else Render();
        }

        void SetConnected(bool value)
        {
            Dispatcher.BeginInvoke(new Action(() =>
            {
                if (connected == value) return;
                connected = value;
                if (!value) focus = null;
                Render();
            }));
        }

        static object Get(Dictionary<string, object> data, string key)
        {
            object value;
            return data != null && data.TryGetValue(key, out value) ? value : null;
        }

        static string Str(Dictionary<string, object> data, string key)
        {
            return Get(data, key) as string ?? "";
        }

        static bool Bool(Dictionary<string, object> data, string key)
        {
            object value = Get(data, key);
            return value is bool && (bool)value;
        }

        static double Number(object value, double fallback)
        {
            if (value == null) return fallback;
            try
            {
                return Convert.ToDouble(value, CultureInfo.InvariantCulture);
            }
            catch (Exception)
            {
                return fallback;
            }
        }

        Dictionary<string, object> ReadJson(string file)
        {
            try
            {
                return File.Exists(file) ? json.DeserializeObject(File.ReadAllText(file, Encoding.UTF8)) as Dictionary<string, object> : null;
            }
            catch (Exception)
            {
                return null;
            }
        }

        // ---------- conversa com a Sinapse ----------

        void ReadLoop()
        {
            while (!closing)
            {
                try
                {
                    using (var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut))
                    {
                        // Uma tentativa só: o Connect com espera fica girando a CPU enquanto o pipe não existe.
                        pipe.Connect(0);
                        SetConnected(true);
                        using (var reader = new StreamReader(pipe, Utf8))
                        {
                            string row;
                            while (!closing && (row = reader.ReadLine()) != null)
                            {
                                string received = row;
                                Dispatcher.BeginInvoke(new Action(() => OnLine(received)));
                            }
                        }
                    }
                }
                catch (Exception)
                {
                    // Sinapse fechada (sem o pipe) ou que acabou de fechar: tenta de novo daqui a pouco.
                }
                if (closing) return;
                SetConnected(false);
                Thread.Sleep(2000);
            }
        }

        void WaitForClose()
        {
            using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, closeEvent))
            {
                signal.WaitOne();
                Dispatcher.BeginInvoke(new Action(Close));
            }
        }

        /** Um clique: vai para a Sinapse aberta; fechada, o app abre no estudo (e, para focar, já com o foco começando). */
        void Run(string command, string id)
        {
            // Quem atende o clique (o Chrome) pode vir para a frente.
            Native.AllowSetForegroundWindow(-1);
            // Tenta o pipe mesmo desconectada: a Sinapse pode ter acabado de abrir, antes da próxima tentativa da barra.
            if (Send(command, id)) return;
            Launch(command, id);
        }

        bool Send(string command, string id)
        {
            var message = new Dictionary<string, object>();
            message["command"] = command;
            message["id"] = id ?? "";
            byte[] bytes = Utf8.GetBytes(json.Serialize(message) + "\n");
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    using (var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut))
                    {
                        pipe.Connect(0);
                        pipe.Write(bytes, 0, bytes.Length);
                        pipe.WaitForPipeDrain();
                    }
                    return true;
                }
                catch (Exception)
                {
                    Thread.Sleep(40);
                }
            }
            return false;
        }

        void Launch(string command, string id)
        {
            string chrome = Str(config, "chrome"), url = Str(config, "url");
            if (chrome == "" || url == "") return;
            var topic = id == null ? null : topics.Find(t => t.Id == id);
            string arguments = AppArguments(Str(config, "profile"), url, topic == null ? null : topic.Href, command == "focus" && topic != null && topic.Focusable);
            try
            {
                Process.Start(new ProcessStartInfo(chrome, arguments) { UseShellExecute = false });
            }
            catch (Exception)
            {
                // O Chrome mudou de lugar: rodar o desktop\install.ps1 de novo atualiza o comando.
            }
        }

        /** Argumentos do Chrome que abrem o app no estudo (só links internos; "?foco=1" já começa o foco), ou no Painel. */
        public static string AppArguments(string profile, string url, string href, bool startFocus)
        {
            string hash = href != null && SafeHref.IsMatch(href) ? href : "#/painel";
            if (startFocus && hash != "#/painel") hash += (hash.Contains("?") ? "&" : "?") + "foco=1";
            return "--profile-directory=\"" + profile + "\" --app=\"" + url + hash + "\"";
        }

        // ---------- barra de tarefas (AppBar) ----------

        void OnSourceInitialized(object sender, EventArgs e)
        {
            hwnd = new WindowInteropHelper(this).Handle;
            var source = HwndSource.FromHwnd(hwnd);
            source.AddHook(WndProc);
            scale = source.CompositionTarget.TransformToDevice.M11;
            // Fora do Alt+Tab e da barra de tarefas, como a própria barra do Windows.
            int style = Native.GetWindowLong(hwnd, Native.GWL_EXSTYLE);
            Native.SetWindowLong(hwnd, Native.GWL_EXSTYLE, (style | Native.WS_EX_TOOLWINDOW) & ~Native.WS_EX_APPWINDOW);
            EnableBlur(glass);
            callbackMessage = Native.RegisterWindowMessage("EstudotecaBarraAppBar");
            taskbarCreated = Native.RegisterWindowMessage("TaskbarCreated");
            Register();
        }

        /** Desfoque do que está atrás da barra, como nos menus translúcidos do Windows (a cor do tema vai por cima). */
        void EnableBlur(bool on)
        {
            var policy = new Native.AccentPolicy { AccentState = on ? 3 : 0 };
            int size = Marshal.SizeOf(policy);
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(policy, pointer, false);
                var data = new Native.CompositionData { Attribute = 19, Data = pointer, SizeOfData = size };
                Native.SetWindowCompositionAttribute(hwnd, ref data);
            }
            finally
            {
                Marshal.FreeHGlobal(pointer);
            }
        }

        Native.APPBARDATA NewData()
        {
            var data = new Native.APPBARDATA();
            data.cbSize = Marshal.SizeOf(typeof(Native.APPBARDATA));
            data.hWnd = hwnd;
            return data;
        }

        void Register()
        {
            var data = NewData();
            data.uCallbackMessage = callbackMessage;
            registered = Native.SHAppBarMessage(Native.ABM_NEW, ref data) != IntPtr.Zero;
            PlaceBar();
        }

        /** Reserva a faixa na borda da tela principal: o Windows encolhe a área das janelas maximizadas para não cobri-la. */
        void PlaceBar()
        {
            if (!registered || placing) return;
            placing = true;
            try
            {
                int width = (int)Math.Round(SystemParameters.PrimaryScreenWidth * scale);
                int screenHeight = (int)Math.Round(SystemParameters.PrimaryScreenHeight * scale);
                int height = (int)Math.Round(BarHeight * scale);
                var data = NewData();
                data.uEdge = edge;
                data.rc.left = 0;
                data.rc.right = width;
                data.rc.top = edge == Native.ABE_TOP ? 0 : screenHeight - height;
                data.rc.bottom = edge == Native.ABE_TOP ? height : screenHeight;
                Native.SHAppBarMessage(Native.ABM_QUERYPOS, ref data);
                if (edge == Native.ABE_TOP) data.rc.bottom = data.rc.top + height;
                else data.rc.top = data.rc.bottom - height;
                Native.SHAppBarMessage(Native.ABM_SETPOS, ref data);
                Left = data.rc.left / scale;
                Top = data.rc.top / scale;
                Width = (data.rc.right - data.rc.left) / scale;
                Height = height / scale;
            }
            finally
            {
                placing = false;
            }
        }

        public void RemoveAppBar()
        {
            if (!registered) return;
            registered = false;
            var data = NewData();
            Native.SHAppBarMessage(Native.ABM_REMOVE, ref data);
        }

        void ToggleEdge()
        {
            edge = edge == Native.ABE_TOP ? Native.ABE_BOTTOM : Native.ABE_TOP;
            Content = BuildUi();
            Render();
            PlaceBar();
            Save();
        }

        /** O comando do atalho do Menu Iniciar (gravado pelo install.ps1), que a opção "Abrir com o Windows" registra. */
        string StartCommand
        {
            get { return Str(config, "start"); }
        }

        bool Autostart
        {
            get
            {
                try
                {
                    using (var key = Registry.CurrentUser.OpenSubKey(RunKey)) return key != null && key.GetValue(RunValue) != null;
                }
                catch (Exception)
                {
                    return false;
                }
            }
            set
            {
                try
                {
                    using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
                    {
                        if (value && StartCommand != "") key.SetValue(RunValue, StartCommand);
                        else key.DeleteValue(RunValue, false);
                    }
                }
                catch (Exception)
                {
                    // Sem acesso ao registro do usuário: a opção fica como estava.
                }
            }
        }

        IntPtr WndProc(IntPtr window, int message, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            if (message == callbackMessage && registered)
            {
                int notification = wParam.ToInt32();
                if (notification == Native.ABN_POSCHANGED) Dispatcher.BeginInvoke(new Action(PlaceBar));
                // Vídeo ou jogo em tela cheia: a barra sai da frente até ele fechar.
                else if (notification == Native.ABN_FULLSCREENAPP) Topmost = lParam == IntPtr.Zero;
                handled = true;
            }
            else if (message == taskbarCreated && taskbarCreated != 0)
            {
                // O Explorer reiniciou e esqueceu a barra: registra de novo.
                RemoveAppBar();
                Dispatcher.BeginInvoke(new Action(Register));
            }
            else if (registered && (message == Native.WM_ACTIVATE || message == Native.WM_WINDOWPOSCHANGED))
            {
                var data = NewData();
                Native.SHAppBarMessage(message == Native.WM_ACTIVATE ? Native.ABM_ACTIVATE : Native.ABM_WINDOWPOSCHANGED, ref data);
            }
            else if (message == Native.WM_DISPLAYCHANGE || message == Native.WM_DPICHANGED)
            {
                Dispatcher.BeginInvoke(new Action(() =>
                {
                    var source = PresentationSource.FromVisual(this);
                    if (source != null) scale = source.CompositionTarget.TransformToDevice.M11;
                    PlaceBar();
                }));
            }
            else if (message == Native.WM_DWMCOLORIZATIONCOLORCHANGED || (message == Native.WM_SETTINGCHANGE && lParam != IntPtr.Zero && Marshal.PtrToStringUni(lParam) == "ImmersiveColorSet"))
            {
                repaint.Stop();
                repaint.Start();
            }
            return IntPtr.Zero;
        }
    }
}
