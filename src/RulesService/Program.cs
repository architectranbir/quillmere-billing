using System.Text.Json.Serialization;
using Quillmere.Platform;
using Quillmere.RulesContract;
using Quillmere.RulesService;

var builder = Service.Create("rules-service", args);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
var app = builder.BuildService();
app.MapPost("/check", (BillFacts bill) => BillRules.Check(bill)).RequireAuthorization(Policies.Service);
app.Run();
