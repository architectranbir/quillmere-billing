using Quillmere.Platform;
using Quillmere.Sap;
using Quillmere.SapSync;

var builder = Service.Create("sap-sync", args);
builder.AddDatabase();
builder.AddSapReader();
await builder.RunJobAsync<ScheduledSync>(args);
