using System.Text.Json;
using System.Text.Json.Serialization;
using Quillmere.RulesContract;

namespace Quillmere.BillingApi;

public sealed class RulesClient(IHttpClientFactory clients)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    /// <summary>Checks many bills in one call.</summary>
    public async Task<IReadOnlyDictionary<string, IReadOnlyList<Finding>>> CheckAsync(IReadOnlyList<BillFacts> bills, CancellationToken stop)
    {
        ArgumentNullException.ThrowIfNull(bills);
        if (bills.Count == 0)
        {
            return new Dictionary<string, IReadOnlyList<Finding>>();
        }

        try
        {
            using var response = await clients.CreateClient("rules-service").PostAsJsonAsync("check", bills, Json, stop);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<List<CheckResult>>(Json, stop))!.ToDictionary(r => r.ProjectId, r => r.Findings);
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !stop.IsCancellationRequested))
        {
            throw new StopException(StatusCodes.Status503ServiceUnavailable, "The billing checks are not available. Please try again in a few minutes.");
        }
    }
}
