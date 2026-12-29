using Quillmere.Platform;
using Quillmere.Sap;
using Quillmere.SapGatewayWorker;

var builder = Service.Create("sap-gateway-worker", args);
builder.AddDatabase();
builder.AddSapReader();
builder.AddSapWriter();
builder.Services.AddHostedService<PostBills>();
builder.Services.AddHostedService<PostAccruals>();
builder.Services.AddHostedService<WaitingProjects>();
var app = builder.BuildService();
app.MapLiveReads();
app.Run();
