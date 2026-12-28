using Quillmere.Platform;
using Quillmere.Sap;
using Quillmere.SapGatewayWorker;

var builder = Service.Create("sap-gateway-worker", args);
builder.AddDatabase();
builder.AddSap(readOnly: false);
builder.Services.AddHostedService<PostBills>();
builder.BuildService().Run();
