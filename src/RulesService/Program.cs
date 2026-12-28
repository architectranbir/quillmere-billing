using System.Text.Json.Serialization;
using Quillmere.Platform;
using Quillmere.RulesContract;
using Quillmere.RulesService;

var builder = Service.Create("rules-service", args);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
var app = builder.BuildService();
app.MapPost("/check", (IReadOnlyList<BillFacts> bills) => bills.Select(BillRules.Check)).RequireAuthorization(Policies.Service);
app.Run();
