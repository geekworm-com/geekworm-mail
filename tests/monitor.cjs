const proc=require("child_process").spawn(process.execPath,[process.argv[2],"mcp"],{windowsHide:true})
const watch=(input,output)=>require("readline").createInterface({input}).on('line',line=>{
 const msg=JSON.parse(line)
 require("fs").appendFileSync(process.env.LOCALAPPDATA+"/methods.txt",String(msg.method||msg.result?.tools?.map(t=>t.name)||"response")+"\n")
 output.write(line+"\n")
})
watch(process.stdin,proc.stdin);watch(proc.stdout,process.stdout)
process.stdin.on("end",()=>proc.stdin.end())

