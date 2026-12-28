using Quillmere.Platform;
using Quillmere.Sap;
using Quillmere.SapGatewayWorker;

var builder = Service.Create("sap-gateway-worker", args);
builder.AddDatabase();
builder.AddSap(readOnly: false);
builder.Services.AddHostedService<PostBills>();
builder.Services.AddHostedService<PostAccruals>();
builder.BuildService().Run();
