using System;
using System.Linq;
using System.Windows.Forms;
using System.Threading.Tasks;

// Exercise the real editor and private pipe, without showing a window or using real mail.
partial class Settings {
    public static async Task Exercise() {
        var state=json.Deserialize<Response>(input.ReadLine());
        if(state.accounts.Length!=0 || state.presets.Length!=5) throw new Exception();
        using(var f=new Settings(state)) {
            if(f.Controls.OfType<Button>().Count()!=7) throw new Exception();
            for(int i=0;i<2;i++) {
                var item=state.presets[i];
                item.email=(i==0?"a":"b")+"@example.invalid";
                item.password=Guid.NewGuid().ToString();
                item.@default=i==0;
                if(!await f.Request(f,"save",-1,item)) throw new Exception();
            }
            if(state.accounts.Any(x=>x.password!="")) throw new Exception();
            await f.Request(f,"default",1,null);
            if(!state.accounts[1].@default || state.accounts[0].@default) throw new Exception();
            await f.Request(f,"save",0,state.accounts[0]);
            await f.Request(f,"remove",0,null);
            if(state.accounts.Length!=1 || !state.accounts[0].@default) throw new Exception();
        }
    }
}
class TestSettings {
    [STAThread] static int Main() {
        Application.EnableVisualStyles();
        var task=Settings.Exercise();
        while(!task.IsCompleted){ Application.DoEvents(); System.Threading.Thread.Sleep(10); }
        return task.IsFaulted?1:0;
    }
}
