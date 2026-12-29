using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http.Resilience;

namespace Quillmere.Sap;

public sealed record SapAssignment(string ProjectId, string Role);

public sealed record SapProjectRef(string ProjectId, DateTime? ChangedOn);

public sealed record SapBillLine(string EntryId, decimal Bill, decimal Postpone, decimal WriteOff, string? Reason);

public sealed record SapBill(string Reference, string ProjectId, string? Text, IReadOnlyList<SapBillLine> Lines);

public sealed record SapAccrual(string Reference, string ProjectId, string ItemId, decimal Amount);

public enum PostOutcome
{
    /// <summary>SAP saved the bill.</summary>
    Posted,

    /// <summary>SAP read the bill and said no.</summary>
    Refused,

    /// <summary>SAP certainly did not save it. Safe to send again.</summary>
    Later,

    /// <summary>No clear answer. SAP may have saved it, so look it up before doing anything else.</summary>
    Unknown,
}

public sealed record PostResult(PostOutcome Outcome, string? Document = null, string? Message = null);

/// <summary>Reads from SAP. It cannot write, so a service that only gets this one can never change anything there.</summary>
public sealed class SapReader(HttpClient http)
{
    public async Task<IReadOnlyList<SapAssignment>> AssignmentsAsync(string partnerId, CancellationToken stop) =>
        await http.GetFromJsonAsync<List<SapAssignment>>($"assignments?partner={Uri.EscapeDataString(partnerId)}", stop) ?? [];

    /// <summary>One project with everything billing needs, as JSON for sap.SaveProject. Null when SAP does not have it.</summary>
    public async Task<string?> ProjectAsync(string projectId, CancellationToken stop)
    {
        using var response = await http.GetAsync(new Uri($"projects/{Uri.EscapeDataString(projectId)}", UriKind.Relative), stop);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }

        response.EnsureSuccessStatusCode();
        return await response.Content.ReadAsStringAsync(stop);
    }

    public async Task<IReadOnlyList<SapProjectRef>> ProjectsAsync(DateTime? changedSince, CancellationToken stop) =>
        await http.GetFromJsonAsync<List<SapProjectRef>>(changedSince is { } t ? $"projects?changedSince={t:yyyy-MM-ddTHH:mm:ss.fffZ}" : "projects", stop) ?? [];
}

/// <summary>
/// Looks up and posts documents. Together with the reader this is the only place that knows the shape of the SAP interfaces.
/// Addresses and field names are assumptions until they are compared with the real API description. Only this file changes then.
/// </summary>
public sealed class SapClient(HttpClient http)
{
    /// <summary>Looks for a bill by our reference. Null when SAP does not have it.</summary>
    public Task<string?> FindBillAsync(string reference, CancellationToken stop) => FindAsync("bills", reference, stop);

    public Task<string?> FindAccrualAsync(string reference, CancellationToken stop) => FindAsync("accruals", reference, stop);

    public Task<PostResult> PostBillAsync(SapBill bill, CancellationToken stop) => PostAsync("bills", bill, stop);

    public Task<PostResult> PostAccrualAsync(SapAccrual accrual, CancellationToken stop) => PostAsync("accruals", accrual, stop);

    private async Task<string?> FindAsync(string kind, string reference, CancellationToken stop)
    {
        var found = await http.GetFromJsonAsync<List<Saved>>($"{kind}?reference={Uri.EscapeDataString(reference)}", stop);
        return found is [var first, ..] ? first.Document : null;
    }

    private async Task<PostResult> PostAsync<T>(string kind, T document, CancellationToken stop)
    {
        try
        {
            using var response = await http.PostAsJsonAsync(kind, document, stop);
            if (response.IsSuccessStatusCode)
            {
                var saved = await response.Content.ReadFromJsonAsync<Saved>(stop);
                return saved is { Document.Length: > 0 } ? new(PostOutcome.Posted, saved.Document) : new(PostOutcome.Unknown, Message: "SAP answered without a document number.");
            }

            return await FromStatusAsync(response, stop);
        }
        catch (HttpRequestException e) when (e.HttpRequestError is HttpRequestError.ConnectionError or HttpRequestError.NameResolutionError)
        {
            return new(PostOutcome.Later, Message: "SAP could not be reached.");
        }
        catch (Exception e) when (e is HttpRequestException or JsonException || (e is TaskCanceledException && !stop.IsCancellationRequested))
        {
            return new(PostOutcome.Unknown, Message: "The answer from SAP was lost.");
        }
    }

    private static async Task<PostResult> FromStatusAsync(HttpResponseMessage response, CancellationToken stop) => response.StatusCode switch
    {
        // Our reference is already in SAP, so an earlier try worked. The lookup finds the number.
        HttpStatusCode.Conflict => new(PostOutcome.Unknown, Message: "SAP already has this reference."),
        HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable => new(PostOutcome.Later, Message: "SAP is busy."),
        HttpStatusCode.BadRequest or HttpStatusCode.UnprocessableEntity => new(PostOutcome.Refused, Message: await ReasonAsync(response, stop)),
        HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => new(PostOutcome.Later, Message: "SAP refused our sign-in."),
        _ => new(PostOutcome.Unknown, Message: $"SAP answered with {(int)response.StatusCode}."),
    };

    private static async Task<string> ReasonAsync(HttpResponseMessage response, CancellationToken stop)
    {
        try
        {
            var problem = await response.Content.ReadFromJsonAsync<Problem>(stop);
            var text = problem?.Message ?? "SAP gave no reason.";
            return text.Length > 400 ? text[..400] : text;
        }
        catch (JsonException)
        {
            return "SAP gave no reason.";
        }
    }

    private sealed record Saved(string Document);

    private sealed record Problem(string? Message);
}

public static class SapSetup
{
    /// <summary>Reading does no harm, so it is tried again.</summary>
    public static void AddSapReader(this WebApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var address = Address(builder);
        builder.Services.AddHttpClient<SapReader>(c =>
        {
            c.BaseAddress = address;
            c.Timeout = TimeSpan.FromSeconds(40);
        }).AddStandardResilienceHandler(o => o.Retry.MaxRetryAttempts = 2);
        builder.Services.AddScoped<ProjectSync>();
    }

    /// <summary>Never tried again here. The gateway decides for itself when to send a bill again.</summary>
    public static void AddSapWriter(this WebApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var address = Address(builder);
        builder.Services.AddHttpClient<SapClient>(c =>
        {
            c.BaseAddress = address;
            c.Timeout = TimeSpan.FromSeconds(15);
        });
    }

    private static Uri Address(WebApplicationBuilder builder) => new((builder.Configuration["Sap:BaseUrl"] ?? throw new InvalidOperationException("Sap:BaseUrl is missing.")).TrimEnd('/') + "/");
}
