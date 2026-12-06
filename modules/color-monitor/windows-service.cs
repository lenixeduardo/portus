using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

public sealed class PortusColorService : ServiceBase {
  private Process child;
  private volatile bool stopping;
  public PortusColorService(){ServiceName="PortusColorMonitor";CanStop=true;CanShutdown=true;}
  public static void Main(){ServiceBase.Run(new PortusColorService());}
  protected override void OnStart(string[] args){
    stopping=false;
    string root=AppDomain.CurrentDomain.BaseDirectory;
    string url=Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Path.Combine(root,"connection.dpapi")),null,DataProtectionScope.LocalMachine));
    var info=new ProcessStartInfo(Path.Combine(root,"runtime","node.exe"),"\""+Path.Combine(root,"runtime","color-monitor","service.mjs")+"\"");
    info.UseShellExecute=false;info.CreateNoWindow=true;info.WorkingDirectory=Path.Combine(root,"runtime");
    info.EnvironmentVariables["PORTUS_DATABASE_URL"]=url;
    info.RedirectStandardOutput=true;info.RedirectStandardError=true;
    child=new Process();child.StartInfo=info;child.EnableRaisingEvents=true;
    child.OutputDataReceived+=(s,e)=>{if(e.Data!=null)WriteStatus("cycle");};
    child.ErrorDataReceived+=(s,e)=>{if(e.Data!=null)WriteStatus("error");};
    child.Exited+=(s,e)=>{if(!stopping)Environment.Exit(1);};
    if(!child.Start())throw new InvalidOperationException("Worker startup failed");
    child.BeginOutputReadLine();child.BeginErrorReadLine();WriteStatus("started");
  }
  private static void WriteStatus(string status){try{File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"status.txt"),DateTime.UtcNow.ToString("o")+" "+status);}catch{}}
  protected override void OnStop(){stopping=true;if(child!=null){try{if(!child.HasExited){child.Kill();child.WaitForExit(10000);}}finally{child.Dispose();child=null;}}WriteStatus("stopped");}
  protected override void OnShutdown(){OnStop();}
}
