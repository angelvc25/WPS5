// Build with .NET Framework 4 csc /optimize+ /platform:anycpu game-focus.cs
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

class GameFocus {
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr handle);
    [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr handle);

    static Process FindGame(int pid, string folder, int launcher) {
        if (pid > 0) {
            var game = Process.GetProcessById(pid);
            return pid != launcher && game.MainWindowHandle != IntPtr.Zero ? game : null;
        }
        if (String.IsNullOrWhiteSpace(folder) || !Path.IsPathRooted(folder)) return null;
        string root = Path.GetFullPath(folder).TrimEnd('\\') + "\\";
        if (root == Path.GetPathRoot(root)) return null;
        Process match = null;
        foreach (var p in Process.GetProcesses()) {
            try {
                if (p.Id == launcher || p.MainWindowHandle == IntPtr.Zero ||
                    !p.MainModule.FileName.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                // Do not guess between a launcher and a game sharing a directory.
                if (match != null) return null;
                match = p;
            } catch (System.ComponentModel.Win32Exception) {
            } catch (InvalidOperationException) { }
        }
        return match;
    }

    // Keep the same handle through resume, even if Windows recycles the PID.
    // EOF on the parent pipe or a missing heartbeat releases the game.
    static int Pause(Process game) {
        IntPtr handle = OpenProcess(0x0800, false, game.Id);
        if (handle == IntPtr.Zero) return 2;
        try {
            if (game.HasExited || NtSuspendProcess(handle) != 0) return 3;
            try {
                while (true) {
                    var line = System.Threading.Tasks.Task.Factory.StartNew(() => Console.ReadLine());
                    if (!line.Wait(5000) || line.Result != "hold") break;
                }
            } finally {
                NtResumeProcess(handle);
            }
        } finally { CloseHandle(handle); }
        return 0;
    }

    [DllImport("user32.dll")] static extern IntPtr FindWindow(string name, string title);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);

    static int Taskbar() {
        var hidden = new System.Collections.Generic.List<IntPtr>();
        try {
            string command;
            while ((command = Console.ReadLine()) != null) {
                if (command == "hide" && hidden.Count == 0) {
                    foreach (string name in new [] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" }) {
                        IntPtr window = FindWindow(name, null);
                        if (window == IntPtr.Zero || !IsWindowVisible(window)) continue;
                        hidden.Add(window);
                        ShowWindowAsync(window, 0);
                    }
                } else if (command == "show") {
                    foreach (var window in hidden) ShowWindowAsync(window, 8); // SW_SHOWNA
                    hidden.Clear();
                }
            }
        } finally {
            foreach (var window in hidden) ShowWindowAsync(window, 8);
        }
        return 0;
    }

    static int Main(string[] args) {
        if (args.Length == 1 && args[0] == "taskbar") return Taskbar();
        if (args.Length != 4) return 1;
        try {
            var game = FindGame(Int32.Parse(args[1]), args[2], Int32.Parse(args[3]));
            if (game == null) return 1;
            IntPtr window = game.MainWindowHandle;
            switch (args[0]) {
                case "pause": return Pause(game);
                case "minimized": return IsIconic(window) ? 0 : 1;
                case "yield":
                    // Do not disturb an Alt+Tab to a third application.
                    if (GetForegroundWindow() == window) ShowWindowAsync(window, 6);
                    break;
                case "home": ShowWindowAsync(window, 6); break;
                case "game":
                    if (IsIconic(window)) {
                        ShowWindowAsync(window, 9);
                        for (int i = 0; i < 20 && IsIconic(window); i++) Thread.Sleep(10);
                    }
                    if (!SetForegroundWindow(window)) return 4;
                    break;
                default: return 1;
            }
            return 0;
        } catch (Exception e) {
            Console.Error.WriteLine(e.Message);
            return 1;
        }
    }
}
