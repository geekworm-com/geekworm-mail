using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Linq;
using System.Collections.Generic;

internal static class Install
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, UIntPtr w, string text,
        uint flags, uint timeout, out UIntPtr result);

    static bool Matches(string part, string folder, bool expand)
    {
        string path = part.Trim().Trim('"');
        if (expand) path = Environment.ExpandEnvironmentVariables(path);
        return String.Equals(path.TrimEnd('\\'), folder, StringComparison.OrdinalIgnoreCase);
    }

    public static string AppendPath(string raw, string folder, bool expand)
    {
        if (raw.Split(';').Any(p => Matches(p, folder, expand))) return raw;
        string updated = raw + (raw.Length == 0 || raw.EndsWith(";") ? "" : ";") + folder;
        if (updated.Length >= 32767) throw new InvalidOperationException("用户 PATH 过长。请先清理无效路径，或跳过安装，直接在解压目录运行。");
        return updated;
    }

    static string CheckNode(out string node)
    {
        const string hint = "请安装 Windows x64 Node.js 24 或更高版本并加入 PATH，或使用独立版。";
        foreach (string entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            string dir = entry.Trim().Trim('"');
            if (dir.Length < 3 || dir[1] != ':' || dir[2] != '\\') continue;
            string path = Path.Combine(dir, "node.exe");
            if (!File.Exists(path)) continue;
            var info = FileVersionInfo.GetVersionInfo(path);
            bool x64 = false;
            using (var reader = new BinaryReader(File.OpenRead(path)))
            {
                if (reader.BaseStream.Length >= 64 && reader.ReadUInt16() == 0x5a4d)
                {
                    reader.BaseStream.Position = 60;
                    uint offset = reader.ReadUInt32();
                    if (offset <= reader.BaseStream.Length - 6)
                    {
                        reader.BaseStream.Position = offset;
                        x64 = reader.ReadUInt32() == 0x4550 && reader.ReadUInt16() == 0x8664;
                    }
                }
            }
            string version = "Node.js " + (info.FileVersion ?? "版本未知") + (x64 ? " x64" : " 非 x64");
            if (!x64 || info.FileMajorPart < 24 || !(info.ProductName ?? "").StartsWith("Node.js"))
                throw new InvalidOperationException(path + "\n" + version + " 不兼容。\n" + hint);
            node = path;
            return version + "\n";
        }
        throw new InvalidOperationException("PATH 中找不到 node.exe。\n" + hint);
    }

    static string SuggestedFolder()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            @"Programs\Geekworm\Mail");
    }

    internal static Form InstallerWindow(string source, bool lite)
    {
        string suggested = SuggestedFolder();
        var form = new Form {
            Text = "安装 Geekworm Mail · " + (lite ? "Lite 轻量版" : "独立版"),
            StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, MinimizeBox = false, AutoScaleMode = AutoScaleMode.Font,
            AutoScaleDimensions = new System.Drawing.SizeF(6, 12),
            ClientSize = new System.Drawing.Size(520, 255)
        };
        var target = new TextBox { Name = "target", Left = 20, Top = 100, Width = 398, Text = suggested };
        var browse = new Button { Text = "浏览…", Left = 425, Top = 98, Width = 75 };
        var reset = new Button { Text = "建议目录", Left = 20, Top = 131, Width = 90 };
        var current = new Button { Text = "使用当前目录", Left = 118, Top = 131, Width = 110 };
        var install = new Button { Text = "确认安装", Left = 308, Top = 211, Width = 92, Height = 28, DialogResult = DialogResult.OK };
        var cancel = new Button { Text = "取消", Left = 408, Top = 211, Width = 92, Height = 28, DialogResult = DialogResult.Cancel };
        form.Controls.AddRange(new Control[] {
            new Label { Text = "当前解压目录", Left = 20, Top = 16, AutoSize = true },
            new TextBox { Left = 20, Top = 36, Width = 480, ReadOnly = true, Text = source, TabStop = false },
            new Label { Text = "安装到（默认使用建议目录）", Left = 20, Top = 79, AutoSize = true },
            target, browse, reset, current,
            new Label { Text = "将更新程序文件并把安装目录加入用户 PATH。已有 config.ini 会保留。",
                Left = 20, Top = 171, Width = 480, Height = 36 }, install, cancel
        });
        reset.Click += delegate { target.Text = suggested; };
        current.Click += delegate { target.Text = source; };
        browse.Click += delegate {
            using (var dialog = new FolderBrowserDialog { Description = "选择仅本人可写的 Geekworm Mail 专用目录",
                ShowNewFolderButton = false, SelectedPath = target.Text })
                if (dialog.ShowDialog(form) == DialogResult.OK) target.Text = dialog.SelectedPath;
        };
        form.CancelButton = cancel;
        form.AcceptButton = install;
        form.ActiveControl = target;
        return form;
    }

    internal static string Destination(string path)
    {
        if (path.Length < 3 || path[1] != ':' || path[2] != '\\' || path.IndexOfAny(new[] {';', '%'}) >= 0)
            throw new InvalidOperationException(@"请填写本机专用目录的完整路径，例如 D:\Geekworm-Mail。路径不能包含分号或百分号。");
        string folder = Path.GetFullPath(path).TrimEnd('\\');
        if (folder.Length <= 2 || new DriveInfo(folder.Substring(0, 1)).DriveType == DriveType.Network)
            throw new InvalidOperationException("请选择本机专用目录，不能使用磁盘根目录或网络驱动器。");
        return folder;
    }

    static bool Identical(string a, string b)
    {
        if (new FileInfo(a).Length != new FileInfo(b).Length) return false;
        using (var sha = SHA256.Create())
        using (var first = File.OpenRead(a))
        using (var second = File.OpenRead(b))
            return sha.ComputeHash(first).SequenceEqual(sha.ComputeHash(second));
    }

    internal static void Deploy(string source, string folder, bool lite, Action updatePath)
    {
        string program = lite ? "geekworm-mail.cjs" : "geekworm-mail.exe";
        var names = new List<string> { program, "install.exe", "config.ini", "INSTALL.md" };
        if (lite) names.Add("geekworm-mail.cmd");
        if (names.Any(n => !File.Exists(Path.Combine(source, n))))
            throw new InvalidOperationException("安装包不完整。请将整个 ZIP 解压到独立目录后重试。");
        if (File.Exists(Path.Combine(folder, lite ? "geekworm-mail.exe" : "geekworm-mail.cjs")) ||
            (!lite && File.Exists(Path.Combine(folder, "geekworm-mail.cmd"))))
            throw new InvalidOperationException("此目录已有另一版本。请为独立版和轻量版选择不同的目录。");
        if (String.Equals(source, folder, StringComparison.OrdinalIgnoreCase)) { updatePath(); return; }
        if (Directory.Exists(folder) && !File.Exists(Path.Combine(folder, program))) {
            string[] retained = { "config.ini", "install.lock", "install.md", "usage.md", "third-party.txt",
                "codex.example.toml", "workbuddy.example.json" };
            foreach (string entry in Directory.EnumerateFileSystemEntries(folder)) {
                string name = Path.GetFileName(entry).ToLowerInvariant();
                if (File.Exists(entry) && (retained.Contains(name) ||
                    (name.StartsWith("previous-") && name.EndsWith(".exe")))) continue;
                throw new InvalidOperationException("目标目录中已有其他文件。请选择空目录或同版本的 Geekworm Mail 安装目录。");
            }
        }
        bool created = !Directory.Exists(folder);
        Directory.CreateDirectory(folder);
        string temp = Path.Combine(folder, ".install-" + Guid.NewGuid().ToString("N"));
        var applied = new Stack<string>();
        bool keepBackup = false;
        try {
            Directory.CreateDirectory(temp);
            foreach (string name in names) {
                string dest = Path.Combine(folder, name);
                if (File.Exists(dest) && (File.GetAttributes(dest) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("目标文件是链接，请改用独立目录。\n" + dest);
                string input = Path.Combine(source, name);
                if (File.Exists(dest) && (name == "config.ini" || Identical(input, dest))) continue;
                string staged = Path.Combine(temp, name);
                File.Copy(input, staged);
                if (File.Exists(dest))
                    File.Replace(staged, dest, staged + ".old");
                else File.Move(staged, dest);
                applied.Push(name);
            }
            updatePath();
        } catch {
            while (applied.Count > 0) {
                string name = applied.Pop(), old = Path.Combine(temp, name + ".old"), dest = Path.Combine(folder, name);
                try {
                    if (File.Exists(old)) File.Replace(old, dest, null);
                    else File.Delete(dest);
                } catch { keepBackup = true; }
            }
            if (keepBackup) throw new IOException("安装未完成，请保留备份并联系管理员。\n" + temp);
            throw;
        } finally {
            try {
                if (!keepBackup && Directory.Exists(temp)) Directory.Delete(temp, true);
                if (created && !Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder);
            } catch (IOException) { /* Temporary files may still be locked. */ }
              catch (UnauthorizedAccessException) { /* Leave locked temporary files in place. */ }
        }
    }

    static int Finish(string[] args)
    {
        string file = Path.Combine(args[1], "geekworm-mail.exe");
        try {
            using (var parent = Process.GetProcessById(Int32.Parse(args[2]))) {
                if (!String.Equals(parent.MainModule.FileName, file, StringComparison.OrdinalIgnoreCase)
                    || !parent.WaitForExit(30000)) return 1;
            }
        } catch (ArgumentException) { /* parent exited */ }
        using (var sha = SHA256.Create())
        using (var stream = File.OpenRead(file)) {
            if (Convert.ToBase64String(sha.ComputeHash(stream)) != args[3]) return 1;
        }
        File.Delete(file);
        return 0;
    }

    static void Register(string folder, string node, string client)
    {
        string app = Path.Combine(folder, node == null ? "geekworm-mail.exe" : "geekworm-mail.cjs");
        string prefix = node == null ? "" : "\"" + app + "\" ";
        var start = new ProcessStartInfo(node ?? app, prefix + "--register " + client + " --json") {
            WorkingDirectory = folder, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        };
        using (var child = Process.Start(start)) {
            child.BeginErrorReadLine();
            string output = child.StandardOutput.ReadToEnd();
            child.WaitForExit();
            if (child.ExitCode != 0 || !output.Contains("\"state\":\"registered\""))
                throw new InvalidOperationException("请在安装目录运行 geekworm-mail --status 检查配置冲突、禁用状态和文件权限。");
        }
    }

    static void WritePath(object original, string updated, RegistryValueKind kind)
    {
        using (var key = Registry.CurrentUser.OpenSubKey("Environment", true)) {
            if (key == null) throw new InvalidOperationException("无法更新用户 PATH，请检查用户环境变量权限。");
            if (!Object.Equals(original, key.GetValue("Path", null, RegistryValueOptions.DoNotExpandEnvironmentNames)))
                throw new InvalidOperationException("安装期间用户 PATH 已更改，请重新运行。");
            key.SetValue("Path", updated, kind);
        }
        UIntPtr result;
        SendMessageTimeout((IntPtr)65535, 26, UIntPtr.Zero, "Environment", 2, 1000, out result);
    }

    [STAThread]
    static int Main(string[] args)
    {
        return Run(args, AppDomain.CurrentDomain.BaseDirectory, WritePath);
    }

    internal static int Run(string[] args, string baseDir, Action<object, string, RegistryValueKind> writePath)
    {
        bool silent = args.Length > 0 && args[0] == "--silent";
        string destination = null, client = null;
        if (silent) {
            for (int i = 1; i < args.Length; i += 2) {
                if (i + 1 >= args.Length) return 2;
                string value = args[i + 1];
                if (args[i] == "--dir" && destination == null && !String.IsNullOrWhiteSpace(value))
                    destination = value;
                else if (args[i] == "--register" && client == null && (value == "codex" || value == "workbuddy"))
                    client = value;
                else return 2;
            }
        }
        bool check = args.Length == 1 && args[0] == "--check";
        bool status = (args.Length == 2 || args.Length == 3) && args[0] == "--path-status";
        bool remove = args.Length == 2 && args[0] == "--remove-path";
        bool finish = args.Length == 4 && args[0] == "--finish";
        if (args.Length != 0 && !silent && !check && !status && !remove && !finish) return 2;
        try
        {
            if (finish) return Finish(args);
            string folder = (status || remove ? Path.GetFullPath(args[1]) : baseDir).TrimEnd('\\');
            if (!silent && args.Length != 0 && (folder.Length <= 2 || folder.StartsWith(@"\\") || folder.IndexOfAny(new[] {';', '%'}) >= 0))
                throw new InvalidOperationException("请使用不含 ; 或 % 的本机专用目录。");
            bool exe = File.Exists(Path.Combine(folder, "geekworm-mail.exe"));
            bool lite = File.Exists(Path.Combine(folder, "geekworm-mail.cjs"));
            if (status && args.Length == 3 && exe)
            {
                foreach (var process in Process.GetProcessesByName("geekworm-mail"))
                using (process)
                {
                    if (process.Id == Int32.Parse(args[2])) continue;
                    try {
                        if (String.Equals(process.MainModule.FileName, Path.Combine(folder, "geekworm-mail.exe"),
                            StringComparison.OrdinalIgnoreCase)) return 11;
                    } catch (InvalidOperationException) { }
                      catch (System.ComponentModel.Win32Exception) { /* unrelated inaccessible process */ }
                }
            }
            if (!status && (exe == lite || (lite && !File.Exists(Path.Combine(folder, "geekworm-mail.cmd")))))
                throw new InvalidOperationException("请先将一个完整版本解压到单独的目录。");
            string source = folder;
            if (args.Length == 0) {
                Application.EnableVisualStyles();
                using (var window = InstallerWindow(source, lite)) {
                    if (window.ShowDialog() != DialogResult.OK) return 0;
                    folder = Destination(window.Controls["target"].Text.Trim());
                }
            }
            if (silent) folder = Destination(destination ?? SuggestedFolder());
            string node = null;
            string runtime = lite && !status && !remove ? CheckNode(out node) : "";
            bool changed;
            using (var key = Registry.CurrentUser.OpenSubKey("Environment", false))
            {
                if (key == null) throw new InvalidOperationException("无法访问用户环境变量。请联系管理员检查权限，或直接在解压目录运行。");
                var value = key.GetValue("Path", null, RegistryValueOptions.DoNotExpandEnvironmentNames);
                var kind = value == null ? RegistryValueKind.ExpandString : key.GetValueKind("Path");
                if (kind != RegistryValueKind.String && kind != RegistryValueKind.ExpandString)
                    throw new InvalidOperationException("用户 PATH 格式异常。请联系管理员核对环境变量，或直接在解压目录运行。");
                string raw = (string)value ?? "";
                bool expand = kind == RegistryValueKind.ExpandString;
                if (status) return raw.Split(';').Any(p => Matches(p, folder, expand)) ? 10 : 0;
                string updated = remove ? String.Join(";", raw.Split(';').Where(p => !Matches(p, folder, expand)))
                    : AppendPath(raw, folder, expand);
                if (check) return 0;
                changed = updated != raw;
                Action save = delegate {
                    if (changed) writePath(value, updated, kind);
                };
                if (remove) save();
                else Deploy(source, folder, lite, save);
            }
            if (remove) return 0;
            if (silent) {
                Console.WriteLine("Installed: " + folder);
                if (client == null) return 0;
                try { Register(folder, node, client); }
                catch (Exception ex) {
                    Console.Error.WriteLine("Registration failed: " + client + ". " + ex.Message);
                    return 3;
                }
                Console.WriteLine("Registered: " + client);
                return 0;
            }
            MessageBox.Show("安装完成\n" + folder + "\n" + runtime +
                (changed ? "已加入用户 PATH" : "用户 PATH 已包含此目录") +
                "\n请在此目录配置 config.ini，双击 " + (lite ? "geekworm-mail.cmd" : "geekworm-mail.exe") +
                " 检查登录。\n重新打开命令提示符后可运行 geekworm-mail --status。", "Geekworm Mail");
            return 0;
        }
        catch (Exception ex)
        {
            if (silent || check) Console.Error.WriteLine(ex.Message);
            if (args.Length == 0) MessageBox.Show(ex.Message + (ex is IOException || ex is UnauthorizedAccessException
                ? "\n请退出正在使用程序的客户端，检查目录写入权限和磁盘空间后重试。" : ""),
                "Geekworm Mail", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
