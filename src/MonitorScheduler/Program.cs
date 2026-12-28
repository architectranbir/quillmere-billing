using Quillmere.MonitorScheduler;
using Quillmere.Platform;

var builder = Service.Create("monitor-scheduler", args);
builder.AddDatabase();
builder.Services.AddHostedService<Watch>();
builder.BuildService().Run();
