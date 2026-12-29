using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Diagnostics;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading.Tasks;

class Endpoint {
    public string host {get;set;}
    public int port {get;set;}
    public string security {get;set;}
}
class Mailbox {
    public string label {get;set;}
    public string email {get;set;}
    public string password {get;set;}
    public bool @default {get;set;}
    public Endpoint imap {get;set;}
    public Endpoint smtp {get;set;}
}
class Response {
    public string version {get;set;}
    public string folder {get;set;}
    public string error {get;set;}
    public string imap {get;set;}
    public string smtp {get;set;}
    public Mailbox[] accounts {get;set;}
    public Mailbox[] presets {get;set;}
}
partial class Settings : Form {
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    static readonly StreamReader input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
    static readonly StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush=true };
    readonly ListView list = new ListView { View=View.Details, FullRowSelect=true, MultiSelect=false, HideSelection=false };
    readonly Label status = new Label { Text="选择邮箱可编辑或测试连接。测试只验证登录。", ForeColor=Color.DimGray };
    readonly Response state;
    static void Place(Control form, Control c, int x,int y,int width,int height=30) {
        c.SetBounds(x,y,width,height);
        form.Controls.Add(c);
    }
    static Button Btn(Control parent,string text,int x,int y,int width, EventHandler click) {
        var b=new Button { Text=text, UseVisualStyleBackColor=true };
        b.Click+=click;
        Place(parent,b,x,y,width,34);
        return b;
    }
    static void Setup(Form f,string title,int w,int h) {
        f.Text=title;
        f.Font=new Font("Microsoft YaHei UI",9);
        f.AutoScaleMode=AutoScaleMode.Dpi;
        f.AutoScaleDimensions=new SizeF(96,96);
        f.ClientSize=new Size(w,h);
        f.StartPosition=FormStartPosition.CenterScreen;
        f.FormBorderStyle=FormBorderStyle.FixedDialog;
        f.MaximizeBox=false;
        f.FormClosing+=(o,e)=>{ if(!f.Enabled && e.CloseReason==CloseReason.UserClosing) e.Cancel=true; };
    }
    public Settings(Response initial) {
        state=initial;
        Setup(this,"Geekworm Mail "+state.version+"  ·  邮箱设置",720,390);
        Place(this,new Label { Text="邮箱账号",Font=new Font(Font,FontStyle.Bold) },20,19,260);
        Place(this,list,20,52,680,208);
        list.Columns.Add("邮箱地址",322);
        list.Columns.Add("默认",62);
        list.Columns.Add("IMAP 收件",133);
        list.Columns.Add("SMTP 发件",133);
        list.DoubleClick+=(o,e)=>EditSelected();
        Place(this,status,20,270,680,42);
        Btn(this,"添加邮箱",20,328,90,(o,e)=>Edit(-1));
        Btn(this,"编辑",116,328,64,(o,e)=>EditSelected());
        Btn(this,"移除",186,328,64,async(o,e)=>{
            int i=Selected();
            if(i>=0 && MessageBox.Show(this,"移除 "+state.accounts[i].email+"？本地缓存和加密凭据将保留。","确认移除",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                await Request(this,"remove",i,null);
        });
        Btn(this,"设为默认",256,328,88,async(o,e)=>{int i=Selected();if(i>=0) await Request(this,"default",i,null);});
        Btn(this,"检查连接",350,328,88,async(o,e)=>{int i=Selected();if(i>=0) await Request(this,"test",i,state.accounts[i]);});
        Btn(this,"打开配置目录",456,328,132,(o,e)=>Process.Start("explorer.exe","\""+state.folder+"\""));
        Btn(this,"关闭",620,328,80,(o,e)=>Close());
        RefreshRows(0);
    }
    void RefreshRows(int index) {
        list.Items.Clear();
        foreach(var a in state.accounts)
            list.Items.Add(new ListViewItem(new[]{a.email,a.@default?"是":"","未检查","未检查"}));
        if(list.Items.Count>0) list.Items[Math.Min(Math.Max(0,index),list.Items.Count-1)].Selected=true;
        else status.Text="还没有邮箱。点击“添加邮箱”开始配置。";
    }
    int Selected() {
        if(list.SelectedIndices.Count>0) return list.SelectedIndices[0];
        status.Text="请先选择一个邮箱。";
        return -1;
    }
    void EditSelected(){ int i=Selected(); if(i>=0) Edit(i); }
    async Task<bool> Request(Form f,string action,int index,Mailbox item) {
        f.Enabled=false;
        f.UseWaitCursor=true;
        try {
            string response=await Task.Run(()=>{
                output.WriteLine(json.Serialize(new {action,index,item}));
                return input.ReadLine();
            });
            var r=json.Deserialize<Response>(response);
            if(r.error!=null) { MessageBox.Show(f,r.error,"邮箱设置"); return false; }
            if(action=="test") {
                if(f==this) {
                    list.Items[index].SubItems[2].Text=r.imap;
                    list.Items[index].SubItems[3].Text=r.smtp;
                }
                MessageBox.Show(f,"IMAP  "+r.imap+"\nSMTP  "+r.smtp,"连接检查");
            } else {
                state.accounts=r.accounts;
                status.Text="已保存到 config.json";
                RefreshRows(index<0?state.accounts.Length-1:index);
            }
            return true;
        } catch(Exception) { MessageBox.Show(f,"无法连接配置程序，请关闭后重新打开。"); return false; }
        finally { f.Enabled=true; f.UseWaitCursor=false; }
    }
    class ServerFields {
        TextBox host=new TextBox();
        NumericUpDown port=new NumericUpDown {Minimum=1,Maximum=65535};
        ComboBox security=new ComboBox { DropDownStyle=ComboBoxStyle.DropDownList };
        public ServerFields(Form f,string name,int y) {
            security.Items.AddRange(new[]{"SSL/TLS","STARTTLS"});
            Place(f,new Label{Text=name},22,y+3,96);
            Place(f,host,122,y,232);
            Place(f,port,362,y,78);
            Place(f,security,448,y,108);
        }
        public void Set(Endpoint v){host.Text=v.host;port.Value=v.port;security.SelectedIndex=v.security=="ssl"?0:1;}
        public Endpoint Get(){return new Endpoint{host=host.Text.Trim(),port=(int)port.Value,security=security.SelectedIndex==0?"ssl":"starttls"};}
    }
    void Edit(int index) {
        using(var f=new Form()){
            bool add=index<0;
            Setup(f,add?"添加邮箱":"编辑邮箱",580,428);
            var provider=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList};
            foreach(var p in state.presets) provider.Items.Add(p.label);
            provider.Items.Add("自定义");
            var email=new TextBox();
            var pass=new TextBox {UseSystemPasswordChar=true,MaxLength=4096};
            var primary=new CheckBox{Text="设为默认邮箱"};
            var reveal=new CheckBox{Text="显示"};
            reveal.CheckedChanged+=(o,e)=>pass.UseSystemPasswordChar=!reveal.Checked;
            Place(f,new Label{Text="邮箱服务商"},22,26,98);
            Place(f,provider,122,22,434);
            Place(f,new Label{Text="邮箱地址"},22,70,98);
            Place(f,email,122,66,434);
            Place(f,new Label{Text="客户端密码"},22,114,98);
            Place(f,pass,122,110,352);
            Place(f,reveal,484,108,72);
            Place(f,new Label{Text=add?"请使用邮箱服务商提供的授权码或应用专用密码。":"留空保留密码。更改邮箱或服务器时请重新输入。",ForeColor=Color.DimGray},122,144,440);
            Place(f,primary,122,169,300);
            Place(f,new Label{Text="服务器地址",ForeColor=Color.DimGray},122,216,220);
            Place(f,new Label{Text="端口",ForeColor=Color.DimGray},362,216,78);
            Place(f,new Label{Text="加密方式",ForeColor=Color.DimGray},448,216,110);
            var imap=new ServerFields(f,"IMAP 收件",244);
            var smtp=new ServerFields(f,"SMTP 发件",290);
            provider.SelectedIndexChanged+=(o,e)=>{
                int n=provider.SelectedIndex;
                if(n>=0 && n<state.presets.Length){imap.Set(state.presets[n].imap); smtp.Set(state.presets[n].smtp);}
            };
            provider.SelectedIndex=add?0:state.presets.Length;
            if(!add) {
                for(int n=0;n<state.presets.Length;n++) {
                    var p=state.presets[n];
                    var a=state.accounts[index];
                    if(json.Serialize(a.imap)==json.Serialize(p.imap) && json.Serialize(a.smtp)==json.Serialize(p.smtp))
                        provider.SelectedIndex=n;
                }
            }
            if(add) primary.Checked=state.accounts.Length==0;
            else {
                var a=state.accounts[index];
                email.Text=a.email; primary.Checked=a.@default;
                imap.Set(a.imap); smtp.Set(a.smtp);
            }
            Func<Mailbox> values=()=>new Mailbox{email=email.Text.Trim(),password=pass.Text,@default=primary.Checked,imap=imap.Get(),smtp=smtp.Get()};
            Btn(f,"测试连接",22,364,106,async(o,e)=>await Request(f,"test",index,values()));
            f.AcceptButton=Btn(f,"保存",356,364,96,async(o,e)=>{
                if(string.IsNullOrWhiteSpace(email.Text) || (add && pass.Text.Length==0)){MessageBox.Show(f,"请填写邮箱地址及客户端密码。");return;}
                if(await Request(f,"save",index,values())) f.Close();
            });
            f.CancelButton=Btn(f,"取消",460,364,96,(o,e)=>f.Close());
            f.ShowDialog(this);
            pass.Clear();
        }
    }
    [STAThread] static int Main(){
        Application.EnableVisualStyles();
        var data=json.Deserialize<Response>(input.ReadLine());
        if(data.error!=null){MessageBox.Show(data.error+"\n"+data.folder,"请检查 config.json");return 1;}
        Application.Run(new Settings(data));
        return 0;
    }
}
