using System.Web.Script.Serialization;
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

    static readonly string Title = "Geekworm Mail " + typeof(Install).Assembly.GetName().Version.ToString(3);
    const string Download = "https://nodejs.org/en/download";
    internal class RuntimeInfo {
        public string code {get;set;}
        public NodeInfo node {get;set;}
        public string status { get { return code=="OK" ? "ok" : "error"; } }
        public string message { get {
            switch(code) {
                case "OK": return "Node.js " + node.version + " x64 · SQLite / FTS5 正常";
                case "NODE_ARCH": return "需要 Windows x64 版本的 Node.js。";
                case "NODE_VERSION": return "Node.js 版本过低，最低要求为 22.23.4。";
                case "NODE_NOT_FOUND": return "找不到 Node.js。";
                case "SQLITE_FEATURES": return "SQLite 缺少事务状态、自定义函数或锁等待支持。";
                case "SQLITE_MISSING": return "无法使用 Node.js 内置 SQLite。";
                case "FTS5_MISSING": return "SQLite 不支持 FTS5 全文索引。";
                default: return "无法运行 node.exe，请检查文件、权限和安装路径。";
            }
        }}
    }
    internal class NodeInfo {
        public bool installed {get;set;}
        public string path {get;set;}
        public string version {get;set;}
        public string architecture {get;set;}
        public bool sqlite {get;set;}
        public string sqliteVersion {get;set;}
        public bool fts5 {get;set;}
    }
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static IEnumerable<string> Locations() {
        foreach (var scope in new[]{EnvironmentVariableTarget.Process,EnvironmentVariableTarget.Machine,EnvironmentVariableTarget.User})
            foreach(string part in (Environment.GetEnvironmentVariable("PATH",scope)??"").Split(';'))
                yield return Environment.ExpandEnvironmentVariables(part.Trim().Trim('"'));
        yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs");
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        yield return Path.Combine(local,"Programs","nodejs");
        yield return Path.Combine(local,"nodejs");
        foreach (var dir in WorkBuddyLocations(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)))
            yield return dir;
    }
    internal static IEnumerable<string> WorkBuddyLocations(string home) {
        if (String.IsNullOrEmpty(home)) yield break;
        string root = Path.Combine(home, @".workbuddy\binaries\node");
        yield return root;
        string[] dirs;
        try { dirs = Directory.GetDirectories(Path.Combine(root, "versions")); }
        catch (IOException) { yield break; }
        catch (UnauthorizedAccessException) { yield break; }
        foreach (var dir in dirs.OrderByDescending(path => {
            Version v;
            return Version.TryParse(Path.GetFileName(path).TrimStart('v').Split('-')[0], out v) ? v : new Version();
        })) yield return dir;
    }
    internal static RuntimeInfo Detect(IEnumerable<string> dirs) {
        RuntimeInfo first = null;
        foreach(var dir in dirs.Distinct(StringComparer.OrdinalIgnoreCase)) {
            if(dir.Length<3 || dir[1]!=':' || dir[2]!='\\' || dir.IndexOfAny(Path.GetInvalidPathChars())>=0) continue;
            string path = Path.Combine(dir,"node.exe");
            if(!File.Exists(path)) continue;
            var result = new RuntimeInfo {code="NODE_INVALID",node=new NodeInfo{path=path}};
            try {
                var meta=FileVersionInfo.GetVersionInfo(path);
                if((meta.ProductName??"").StartsWith("Node.js",StringComparison.OrdinalIgnoreCase)) {
                    result.node.installed=true;
                    result.node.version=meta.FileVersion;
                    if(new Version(meta.FileMajorPart,meta.FileMinorPart,meta.FileBuildPart) < new Version(22,23,4)) result.code="NODE_VERSION";
                    else {
                        using(var resource = new StreamReader(typeof(Install).Assembly.GetManifestResourceStream("probe"))) {
                            string js=resource.ReadToEnd()+"\nprocess.stdout.write(JSON.stringify(inspectMailRuntime()))";
                            var start=new ProcessStartInfo(path,"--no-warnings -e \""+js+"\""){
                                UseShellExecute=false, CreateNoWindow=true, WorkingDirectory=dir,
                                RedirectStandardOutput=true, RedirectStandardError=true, StandardOutputEncoding=System.Text.Encoding.UTF8
                            };
                            using(var child=Process.Start(start)){
                                child.BeginErrorReadLine();
                                var output=child.StandardOutput.ReadToEndAsync();
                                if(!child.WaitForExit(7000)) child.Kill();
                                else if(child.ExitCode==0 && output.Wait(1000)){
                                    var detected=Json.Deserialize<RuntimeInfo>(output.Result);
                                    if(detected!=null && detected.node!=null) {
                                        result=detected;
                                        result.node.path=Path.GetFullPath(path);
                                        if(result.code=="OK") return result;
                                    }
                                }
                            }
                        }
                    }
                }
            } catch(Exception) { /* Continue with other installations. */ }
            if(first==null || !first.node.installed) first=result;
        }
        return first??new RuntimeInfo{code="NODE_NOT_FOUND",node=new NodeInfo()};
    }
    internal static Form Guide(RuntimeInfo result) {
        var form=new Form {Text=Title + " · Node.js 安装指引", StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, AutoScaleMode=AutoScaleMode.Font,
            ClientSize=new System.Drawing.Size(540,240)};
        form.Controls.Add(new Label {Left=18,Top=16,Width=505,Height=76,
            UseMnemonic=false, Text=result.message+(result.node.installed?"\n检测到 Node.js "+result.node.version:"")+"\n"+result.node.path});
        form.Controls.Add(new Label {Left=18,Top=94,Width=505,Height=85,
            Text="请下载 Node.js LTS 的 Windows x64 安装程序（22.23.4 或更高版本）。\n保留 Add to PATH 选项，安装完成后点击“重新检测”。\n程序需要内置 SQLite 和 FTS5，无需另装数据库。"});
        var download=new Button{Text="前往官网下载",Left=18,Top=186,Width=118,Height=32};
        download.Click+=delegate { Process.Start(new ProcessStartInfo(Download){UseShellExecute=true}); };
        var guide=new Button{Text="查看安装指南",Left=144,Top=186,Width=118,Height=32};
        guide.Click+=delegate {
            var path=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"INSTALL.md");
            if(File.Exists(path)) Process.Start(Path.Combine(Environment.SystemDirectory,"notepad.exe"),"\""+path+"\"");
            else MessageBox.Show(form,"请完整解压 ZIP 后查看 INSTALL.md。");
        };
        var retry=new Button{Text="重新检测",Left=294,Top=186,Width=110,Height=32,DialogResult=DialogResult.Retry};
        var exit=new Button{Text="退出",Left=412,Top=186,Width=110,Height=32,DialogResult=DialogResult.Cancel};
        form.Controls.AddRange(new Control[]{download,guide,retry,exit});
        form.CancelButton=exit;
        form.AcceptButton=retry;
        return form;
    }
    internal static string SuggestedFolder()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            @"Programs\Geekworm\Mail");
    }

    internal static Form InstallerWindow(string source, NodeInfo node, Dictionary<string,string> clients)
    {
        string suggested = SuggestedFolder();
        var form = new Form {
            Text = "安装 " + Title, Font = new System.Drawing.Font("Microsoft YaHei UI", 9F),
            StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, MinimizeBox = false, AutoScaleMode = AutoScaleMode.Dpi,
            AutoScaleDimensions = new System.Drawing.SizeF(96,96),
            BackColor = System.Drawing.Color.White, ClientSize = new System.Drawing.Size(536, 514)
        };
        var heading = new System.Drawing.Font(form.Font,System.Drawing.FontStyle.Bold);
        var green = System.Drawing.Color.FromArgb(16,112,66);
        var tip = new ToolTip { AutoPopDelay=15000 };
        form.Disposed += delegate { tip.Dispose(); heading.Dispose(); };
        var origin = node.path.IndexOf(@"\.workbuddy\binaries\node\",StringComparison.OrdinalIgnoreCase)>=0 ? "WorkBuddy" : "系统";
        var nodeLine = new Label {Text="✓  Node.js "+node.version+" x64（"+origin+"）", ForeColor=green, Left=32, Top=46, AutoSize=true};
        tip.SetToolTip(nodeLine,node.path);
        var target = new TextBox {Name="target",Left=22,Top=172,Width=397,Text=suggested};
        var browse = new Button {Text="浏览…",Left=428,Top=169,Width=86,Height=29};
        var reset = new Button {Text="建议目录",Left=22,Top=205,Width=98,Height=30};
        var current = new Button {Text="使用当前目录",Left=130,Top=205,Width=124,Height=30};
        tip.SetToolTip(current,source);
        var codex = new CheckBox {Name="codex",Left=26,Top=282,AutoSize=true};
        var buddy = new CheckBox {Name="workbuddy",Left=264,Top=282,AutoSize=true};
        var codexState = new Label {Name="codexState",Left=codex.Left,Top=codex.Top,AutoSize=true};
        var buddyState = new Label {Name="workbuddyState",Left=buddy.Left,Top=buddy.Top,AutoSize=true};
        var settings = new CheckBox {Name="settings",Text="安装完成后打开邮箱设置",Left=26,Top=336,AutoSize=true,Checked=true};
        var note = new Label {Left=22,Name="note",Top=375,Width=494,Height=76};
        var install = new Button {Text="确认安装",Left=300,Top=461,Width=110,Height=34,DialogResult=DialogResult.OK};
        var cancel = new Button {Text="取消",Left=422,Top=461,Width=92,Height=34,DialogResult=DialogResult.Cancel};
        form.Controls.AddRange(new Control[] {
            new Label { Text="运行环境",Left=22,Top=16,Font=heading,AutoSize=true },
            nodeLine,
            new Label { Text="✓  SQLite "+node.sqliteVersion,Left=32,Top=72,AutoSize=true,ForeColor=green },
            new Label { Text="✓  FTS5 全文检索",Left=32,Top=98,AutoSize=true,ForeColor=green },
            new Label { Text="安装目录",Left=22,Top=141,Font=heading,AutoSize=true },
            target,browse,reset,current,
            new Label { Text="MCP 注册（可选）",Left=22,Top=252,Font=heading,AutoSize=true },
            codex,buddy,codexState,buddyState,settings,note,install,cancel
        });
        EventHandler refresh = delegate {
            string dest=target.Text.Trim().TrimEnd('\\');
            foreach (var box in new[]{codex,buddy}) {
                string value;
                if (!clients.TryGetValue(box.Name,out value)) value="unavailable";
                bool registered=String.Equals(dest,value,StringComparison.OrdinalIgnoreCase) && Path.IsPathRooted(value);
                var state=box==codex?codexState:buddyState;
                box.Text=box==codex?"Codex":"WorkBuddy";
                box.Visible=box.Enabled=value=="absent";
                state.Visible=!box.Enabled;
                state.ForeColor=registered?green:System.Drawing.Color.SaddleBrown;
                state.Text=registered?"✓  "+box.Text+" 已注册":box.Text+
                    (value=="unavailable"?"（请检查配置）":"（已注册到其他目录）");
            }
            string action="安装", hint="";
            if (dest.Length>2 && dest[1]==':' && dest[2]=='\\' && dest.IndexOfAny(Path.GetInvalidPathChars())<0 &&
                File.Exists(Path.Combine(dest,"geekworm-mail.cjs"))) {
                action="升级";
                try {
                    var old=System.Reflection.AssemblyName.GetAssemblyName(Path.Combine(dest,"install.exe")).Version;
                    var next=typeof(Install).Assembly.GetName().Version;
                    if (old.Major!=0 || old.Minor!=0) {
                        hint="当前版本 "+old.ToString(3);
                        if (old==next) action="重新安装";
                        if (old>next) { action="降级"; hint+="    目标版本较低，请确认是否降级。"; }
                    }
                } catch(Exception) { /* Unversioned installer. */ }
            }
            form.Text=action+" "+Title;
            install.Text=action=="重新安装"?action:"确认"+action;
            note.Text=(hint.Length==0?"":hint+"\n")+"保留已有邮箱配置、密码和邮件数据。\n安装目录将加入用户 PATH。未勾选的客户端配置保持不变。";
        };
        target.TextChanged+=refresh;
        refresh(null,EventArgs.Empty);
        reset.Click += delegate { target.Text = suggested; };
        current.Click += delegate { target.Text = source; };
        browse.Click += delegate {
            using (var dialog = new FolderBrowserDialog { Description = "选择仅本人可写的 Geekworm Mail 专用目录",
                ShowNewFolderButton = false, SelectedPath = target.Text })
                if (dialog.ShowDialog(form) == DialogResult.OK) target.Text = dialog.SelectedPath;
        };
        form.CancelButton = cancel;
        form.AcceptButton = install;
        form.ActiveControl = install;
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

    internal static void Deploy(string source, string folder, Action updatePath)
    {
        string program = "geekworm-mail.cjs";
        var names = new List<string> { program, "install.exe", "INSTALL.md" };
        names.Add("geekworm-mail.cmd");
        if (names.Any(n => !File.Exists(Path.Combine(source, n))))
            throw new InvalidOperationException("安装包不完整。请将整个 ZIP 解压到独立目录后重试。");
        if (File.Exists(Path.Combine(folder, "geekworm-mail.exe")))
            throw new InvalidOperationException("此目录有旧版 EXE，请先用旧程序卸载，或选择其他空目录。");
        bool same = String.Equals(source, folder, StringComparison.OrdinalIgnoreCase);
        if (Directory.Exists(folder) && !File.Exists(Path.Combine(folder, program))) {
            string[] retained = { "config.json", "install.lock", "install.md", "usage.md", "third-party.txt",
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
                if (same) break;
                string dest = Path.Combine(folder, name);
                if (File.Exists(dest) && (File.GetAttributes(dest) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("目标文件是链接，请改用独立目录。\n" + dest);
                string input = Path.Combine(source, name);
                if (File.Exists(dest) && Identical(input, dest)) continue;
                string staged = Path.Combine(temp, name);
                File.Copy(input, staged);
                if (File.Exists(dest))
                    File.Replace(staged, dest, staged + ".old");
                else File.Move(staged, dest);
                applied.Push(name);
            }
            string config = Path.Combine(folder, "config.json");
            if (!File.Exists(config)) {
                string staged = Path.Combine(temp, "config.json");
                using (var data = typeof(Install).Assembly.GetManifestResourceStream("template"))
                using (var output = File.Create(staged)) data.CopyTo(output);
                File.Move(staged, config);
                applied.Push("config.json");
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

    // Use the Unicode shell interface even on Windows with a non-Chinese system locale.
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    class ShellLink { }

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"),
        InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] System.Text.StringBuilder path, int size, IntPtr data, uint flags);
        void GetIDList(out IntPtr id);
        void SetIDList(IntPtr id);
        void GetDescription(IntPtr text, int size);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory(IntPtr path, int size);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string path);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] System.Text.StringBuilder args, int size);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out ushort key);
        void SetHotkey(ushort key);
        void GetShowCmd(out int cmd);
        void SetShowCmd(int cmd);
        void GetIconLocation(IntPtr path, int size, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    internal static void Menu(string root, string folder, bool remove) {
        string dir=Path.Combine(root,"Geekworm Mail");
        if(!remove) Directory.CreateDirectory(dir);
        if(!Directory.Exists(dir)) return;
        foreach(bool settings in new[]{true,false}){
            string path=Path.Combine(dir,settings?"邮箱设置.lnk":"打开安装目录.lnk");
            string target=settings?Path.Combine(folder,"geekworm-mail.cmd"):folder;
            string arguments=settings?"--settings":"";
            if(remove && !File.Exists(path)) continue;
            var link=(IShellLinkW)new ShellLink();
            try {
                var file=(System.Runtime.InteropServices.ComTypes.IPersistFile)link;
                if(File.Exists(path)) {
                    file.Load(path, 0);
                    var actual=new System.Text.StringBuilder(32768);
                    var args=new System.Text.StringBuilder(32768);
                    link.GetPath(actual, actual.Capacity, IntPtr.Zero, 4); // SLGP_RAWPATH
                    link.GetArguments(args, args.Capacity);
                    if(!String.Equals(actual.ToString(),target,StringComparison.OrdinalIgnoreCase)
                        || args.ToString()!=arguments) continue;
                }
                if(remove) { File.Delete(path); continue; }
                link.SetPath(target);
                link.SetArguments(arguments);
                link.SetWorkingDirectory(folder);
                file.Save(path, true);
            } finally {
                Marshal.ReleaseComObject(link);
            }
        }
        if(remove && !Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir);
    }

    static ProcessStartInfo StartNode(string node,string folder,string args) {
        return new ProcessStartInfo(node, "\""+Path.Combine(folder,"geekworm-mail.cjs")+"\" "+args) {
            WorkingDirectory=folder, UseShellExecute=false, CreateNoWindow=true
        };
    }

    internal static Dictionary<string,string> ClientInfo(string node, string source) {
        var info=StartNode(node,source,"--installer-clients");
        info.RedirectStandardOutput=true;
        info.StandardOutputEncoding=System.Text.Encoding.UTF8;
        try {
            using (var child=Process.Start(info)) {
                var output=child.StandardOutput.ReadToEndAsync();
                if (!child.WaitForExit(8000)) child.Kill();
                else if(child.ExitCode==0 && output.Wait(1000))
                    return Json.Deserialize<Dictionary<string,string>>(output.Result);
            }
        } catch(Exception) { /* Registration is optional. */ }
        return new Dictionary<string,string>();
    }

    // Stable stdio entry point for versioned WorkBuddy installations.
    static int LaunchMcp(string folder, string dataDir) {
        var runtime=Detect(Locations());
        if(runtime.code!="OK") { Console.Error.WriteLine(runtime.message); return 1; }
        if(dataDir!=null && (String.IsNullOrWhiteSpace(dataDir) || dataDir.IndexOf('"')>=0 || !Path.IsPathRooted(dataDir))) return 2;
        string args=dataDir==null ? "mcp" : "--data-dir \""+dataDir.TrimEnd('\\','/')+"\" mcp";
        var info=StartNode(runtime.node.path,folder,args);
        // Redirect only diagnostics so the server inherits the client's stdin/stdout pipes directly.
        info.RedirectStandardError=true;
        using(var child=Process.Start(info)) {
            child.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                if(e.Data!=null) Console.Error.WriteLine(e.Data);
            };
            child.BeginErrorReadLine();
            child.WaitForExit();
            return child.ExitCode;
        }
    }

    static void Register(string folder, string node, string client)
    {
        string app = Path.Combine(folder, "geekworm-mail.cjs");
        string prefix = "\"" + app + "\" ";
        var start = new ProcessStartInfo(node, prefix + "--register " + client + " --json") {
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
        return Run(args, AppDomain.CurrentDomain.BaseDirectory, WritePath, Environment.GetFolderPath(Environment.SpecialFolder.Programs));
    }

    internal static int Run(string[] args, string baseDir, Action<object, string, RegistryValueKind> writePath, string menuRoot)
    {
        if (args.Length>0 && args[0]=="--mcp") {
            if(args.Length!=1 && !(args.Length==3 && args[1]=="--data-dir")) return 2;
            try { return LaunchMcp(baseDir,args.Length==3?args[2]:null); }
            catch(Exception) { Console.Error.WriteLine("MCP_START_FAILED"); return 1; }
        }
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
        bool json = args.Length==2 && args[0]=="--check" && args[1]=="--json";
        bool check = json || (args.Length == 1 && args[0] == "--check");
        bool locate = args.Length==1 && args[0]=="--node-path";
        bool status = args.Length == 2 && args[0] == "--path-status";
        bool remove = args.Length == 2 && args[0] == "--remove-path";
        if (args.Length != 0 && !silent && !check && !status && !remove && !locate) return 2;
        try
        {
            string folder = (status || remove ? Path.GetFullPath(args[1]) : baseDir).TrimEnd('\\');
            if (!silent && args.Length != 0 && (folder.Length <= 2 || folder.StartsWith(@"\\") || folder.IndexOfAny(new[] {';', '%'}) >= 0))
                throw new InvalidOperationException("请使用不含 ; 或 % 的本机专用目录。");
            string source=folder;
            string node=null;
            NodeInfo runtime=null;
            var registrations=new List<string>();
            bool settings=false;
            if(!status && !remove){
                if(args.Length==0) Application.EnableVisualStyles();
                for(;;){
                    var detected=Detect(Locations());
                    if(check || locate){
                        if(locate) {
                            if(detected.status=="ok") Console.WriteLine(detected.node.path);
                        } else {
                            using(var writer=new StreamWriter(Console.OpenStandardOutput(),new System.Text.UTF8Encoding(false)))
                                writer.WriteLine(json?Json.Serialize(detected):detected.message+"\n"+(detected.status=="ok"?detected.node.path:Download));
                        }
                        return detected.status=="ok"?0:1;
                    }
                    if(detected.status=="ok"){node=detected.node.path;runtime=detected.node;break;}
                    if(silent) throw new InvalidOperationException(detected.code+" "+detected.message+" "+Download);
                    using(var guide=Guide(detected)) if(guide.ShowDialog()!=DialogResult.Retry) return 1;
                }
            }
            if(args.Length==0){
                using(var window=InstallerWindow(source,runtime,ClientInfo(node,source))){
                    if(window.ShowDialog()!=DialogResult.OK) return 0;
                    folder=Destination(window.Controls["target"].Text.Trim());
                    foreach(var c in new[]{"codex","workbuddy"}) {
                        var box=(CheckBox)window.Controls[c];
                        if(box.Enabled && box.Checked) registrations.Add(c);
                    }
                    settings=((CheckBox)window.Controls["settings"]).Checked;
                }
            }
            if (silent) folder = Destination(destination ?? SuggestedFolder());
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
                changed = updated != raw;
                Action save = delegate {
                    if (changed) writePath(value, updated, kind);
                };
                if (remove) save();
                else Deploy(source, folder, save);
            }
            if (!String.IsNullOrEmpty(menuRoot)) {
                try { Menu(menuRoot,folder,remove); }
                catch(Exception) {
                    if(args.Length==0) MessageBox.Show("无法更新开始菜单快捷方式。可在安装目录双击 geekworm-mail.cmd。");
                    else Console.Error.WriteLine("SHORTCUT_UPDATE_FAILED");
                }
            }
            if (remove) return 0;
            if (silent) {
                Console.WriteLine("Installed: " + folder);
                if (client!=null) registrations.Add(client);
            }
            var failed=new List<string>();
            foreach(string c in registrations) {
                try {
                    Register(folder,node,c);
                    if(silent) Console.WriteLine("Registered: " + c);
                } catch(Exception ex) {
                    failed.Add(c);
                    if(silent) Console.Error.WriteLine("Registration failed: " + c + ". " + ex.Message);
                }
            }
            if(!silent) {
                string message="安装完成\n"+folder+"\n请重新打开 AI 客户端以使用新版本。";
                if(failed.Count>0) message+="\n注册未完成："+String.Join(", ",failed)+"。请运行 geekworm-mail --status 检查。";
                MessageBox.Show(message,Title);
                if(settings) {
                    try { Process.Start(StartNode(node,folder,"--settings")).Dispose(); }
                    catch(Exception) { MessageBox.Show("请在安装目录双击 geekworm-mail.cmd 打开邮箱设置。",Title); }
                }
            }
            return failed.Count==0?0:3;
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
