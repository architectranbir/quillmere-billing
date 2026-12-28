using System.Text.Json;
using System.Text.Json.Serialization;
using Quillmere.RulesContract;

namespace Quillmere.BillingApi;

public sealed class RulesClient(IHttpClientFactory clients)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    public async Task<IReadOnlyList<Finding>> CheckAsync(BillFacts facts, CancellationToken stop)
    {
        try
        {
            using var response = await clients.CreateClient("rules-service").PostAsJsonAsync("check", facts, Json, stop);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<CheckResult>(Json, stop))!.Findings;
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !stop.IsCancellationRequested))
        {
            throw new StopException(StatusCodes.Status503ServiceUnavailable, "The billing checks are not available. Please try again in a few minutes.");
        }
    }
}
