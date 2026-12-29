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
            }, null);
        }
        var missing=Install.Detect(new[]{root});
        Assert(missing.code=="NODE_NOT_FOUND" && !missing.node.installed);
        using(var form=Install.Guide(missing)) {
            Click(form,"重新检测");
            Assert(form.DialogResult==DialogResult.Retry);
        }
        {
            string source = Path.Combine(root, "Package");
            string dest = Install.Destination(source + " 安装 测试");
            string program = "geekworm-mail.cjs";
            Directory.CreateDirectory(source);
            using (var form = Install.InstallerWindow(source)) {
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
            foreach (string name in new[] { program, "install.exe", "INSTALL.md" })
                File.WriteAllText(Path.Combine(source, name), "first");
            File.WriteAllText(Path.Combine(source, "geekworm-mail.cmd"), "launcher");
            File.WriteAllText(Path.Combine(source, "extra.txt"), "skip");
            string path = "existing";
            Action save = delegate { path = Install.AppendPath(path, dest, false); };
            Install.Deploy(source, dest, save);
            Assert(!File.Exists(Path.Combine(dest, "extra.txt")));
            Assert(File.Exists(Path.Combine(dest, "geekworm-mail.cmd")));
            string config = Path.Combine(dest, "config.json"), app = Path.Combine(dest, program);
            Assert(File.ReadAllText(config).Contains("accounts"));
            File.WriteAllText(config, "personal");
            File.WriteAllText(Path.Combine(source, program), "upgrade");
            try {
                Install.Deploy(source, dest, delegate { throw new IOException("PATH locked"); });
                throw new Exception("Expected failure");
            } catch (IOException e) { Assert(e.Message == "PATH locked"); }
            Assert(File.ReadAllText(app) == "first" && File.ReadAllText(config) == "personal");
            Install.Deploy(source, dest, save);
            Install.Deploy(dest, dest, save);
            Assert(path == "existing;" + dest && File.ReadAllText(app) == "upgrade" && File.ReadAllText(config) == "personal");
            var menu = Path.Combine(root,"menu");
            Install.Menu(menu,dest,false);
            string menuDir=Path.Combine(menu,"Geekworm Mail");
            Assert(Directory.GetFiles(menuDir,"*.lnk").Length==2);
            Install.Menu(menu,source,true);
            Assert(Directory.GetFiles(menuDir,"*.lnk").Length==2);
            Install.Menu(menu,dest,true);
            Assert(!Directory.Exists(menuDir));
            File.WriteAllText(Path.Combine(dest, "geekworm-mail.exe"), "other");
            try {
                Install.Deploy(source, dest, delegate { throw new Exception("unexpected PATH change"); });
                throw new Exception("Mixed editions accepted");
            } catch (InvalidOperationException) { }
            Console.WriteLine("PASS installer dialog, copy, upgrade, rollback, same path, edition conflict " + program);
        }
        return 0;
    }
}
