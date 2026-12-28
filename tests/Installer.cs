using System;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using System.Reflection;

class InstallerTests
{
    static void Assert(bool ok) { if (!ok) throw new Exception("Installer assertion failed"); }
    static void Click(Form form, string text)
    {
        Button button = form.Controls.OfType<Button>().Single(b => b.Text == text);
        typeof(Button).GetMethod("OnClick", BindingFlags.NonPublic | BindingFlags.Instance)
            .Invoke(button, new object[] { EventArgs.Empty });
    }

    [STAThread]
    static int Main(string[] args)
    {
        string root = Path.GetFullPath(args[0]);
        if (args.Length > 1) {
            Assert(args[1] == "--silent" && args[2] == "--dir" && args[3] == root + " target");
            return Install.Run(args.Skip(1).ToArray(), root, (key, path, kind) => {
                Assert(path.Split(';').Contains(args[3]));
            });
        }
        foreach (bool lite in new[] { false, true }) {
            string source = Path.Combine(root, lite ? "Lite" : "Standalone");
            string dest = Install.Destination(source + " 安装 测试");
            string program = lite ? "geekworm-mail.cjs" : "geekworm-mail.exe";
            Directory.CreateDirectory(source);
            using (var form = Install.InstallerWindow(source, lite)) {
                Control target = form.Controls["target"];
                string suggested = target.Text;
                Assert(suggested == Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    @"Programs\Geekworm\Mail"));
                Click(form, "使用当前目录");
                Assert(target.Text == source);
                Click(form, "建议目录");
                Assert(target.Text == suggested);
                target.Text = dest;
                Assert(((Button)form.CancelButton).DialogResult == DialogResult.Cancel);
                Assert(((Button)form.AcceptButton).DialogResult == DialogResult.OK);
                Click(form, "取消");
                Assert(form.DialogResult == DialogResult.Cancel && !Directory.Exists(dest));
            }
            foreach (string name in new[] { program, "install.exe", "config.ini", "INSTALL.md" })
                File.WriteAllText(Path.Combine(source, name), "first");
            if (lite) File.WriteAllText(Path.Combine(source, "geekworm-mail.cmd"), "launcher");
            File.WriteAllText(Path.Combine(source, "extra.txt"), "skip");
            string path = "existing";
            Action save = delegate { path = Install.AppendPath(path, dest, false); };
            Install.Deploy(source, dest, lite, save);
            Assert(!File.Exists(Path.Combine(dest, "extra.txt")));
            Assert(File.Exists(Path.Combine(dest, "geekworm-mail.cmd")) == lite);
            string config = Path.Combine(dest, "config.ini"), app = Path.Combine(dest, program);
            Assert(File.ReadAllText(config) == "first");
            File.WriteAllText(config, "personal");
            File.WriteAllText(Path.Combine(source, program), "upgrade");
            try {
                Install.Deploy(source, dest, lite, delegate { throw new IOException("PATH locked"); });
                throw new Exception("Expected failure");
            } catch (IOException e) { Assert(e.Message == "PATH locked"); }
            Assert(File.ReadAllText(app) == "first" && File.ReadAllText(config) == "personal");
            Install.Deploy(source, dest, lite, save);
            Install.Deploy(dest, dest, lite, save);
            Assert(path == "existing;" + dest && File.ReadAllText(app) == "upgrade" && File.ReadAllText(config) == "personal");
            File.WriteAllText(Path.Combine(dest, lite ? "geekworm-mail.exe" : "geekworm-mail.cjs"), "other");
            try {
                Install.Deploy(source, dest, lite, delegate { throw new Exception("unexpected PATH change"); });
                throw new Exception("Mixed editions accepted");
            } catch (InvalidOperationException) { }
            Console.WriteLine("PASS installer dialog, copy, upgrade, rollback, same path, edition conflict " + program);
        }
        return 0;
    }
}
