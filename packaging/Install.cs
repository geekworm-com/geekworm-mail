using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Linq;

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

    static string CheckNode()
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
            return version + "\n";
        }
        throw new InvalidOperationException("PATH 中找不到 node.exe。\n" + hint);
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

    [STAThread]
    static int Main(string[] args)
    {
        bool check = args.Length == 1 && args[0] == "--check";
        bool status = (args.Length == 2 || args.Length == 3) && args[0] == "--path-status";
        bool remove = args.Length == 2 && args[0] == "--remove-path";
        bool finish = args.Length == 4 && args[0] == "--finish";
        if (args.Length != 0 && !check && !status && !remove && !finish) return 2;
        try
        {
            if (finish) return Finish(args);
            string folder = (status || remove ? Path.GetFullPath(args[1]) : AppDomain.CurrentDomain.BaseDirectory).TrimEnd('\\');
            if (folder.Length <= 2 || folder.StartsWith(@"\\") || folder.IndexOfAny(new[] {';', '%'}) >= 0)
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
            string runtime = lite && !status && !remove ? CheckNode() : "";
            bool changed;
            using (var key = Registry.CurrentUser.OpenSubKey("Environment", !check && !status))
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
                if (changed) key.SetValue("Path", updated, kind);
            }
            if (changed)
            {
                UIntPtr result;
                SendMessageTimeout((IntPtr)65535, 26, UIntPtr.Zero, "Environment", 2, 1000, out result);
            }
            if (remove) return 0;
            MessageBox.Show(runtime + (changed ? "已加入用户 PATH" : "用户 PATH 已包含此目录") +
                "\n" + folder + "\n请重新打开终端和 AI 客户端，运行 geekworm-mail --mcp-config。", "Geekworm Mail");
            return 0;
        }
        catch (Exception ex)
        {
            if (args.Length == 0) MessageBox.Show(ex.Message, "Geekworm Mail", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
