using Azure.Monitor.OpenTelemetry.Exporter;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using OpenTelemetry;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

namespace Quillmere.Platform;

/// <summary>What every service has in common: health, logs, traces and sign-in between services.</summary>
public static class Service
{
    public const string Meter = "Quillmere";

    public static WebApplicationBuilder Create(string name, string[] args)
    {
        // The images have no shell, so the container health check runs the service itself with this argument.
        if (args.Contains("--health"))
        {
            Environment.Exit(IsHealthy() ? 0 : 1);
        }

        var builder = WebApplication.CreateBuilder(args);
        builder.WebHost.ConfigureKestrel(k => k.AddServerHeader = false);
        builder.Services.AddSingleton(new ServiceName(name));
        builder.Services.AddHealthChecks();
        builder.Services.AddProblemDetails();
        builder.AddTokens();

        if (!builder.Environment.IsDevelopment())
        {
            builder.Logging.ClearProviders().AddJsonConsole(o => o.IncludeScopes = true);
        }

        if (builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"] is { Length: > 0 })
        {
            builder.Logging.AddOpenTelemetry(o => o.IncludeScopes = true);
            builder.Services.AddOpenTelemetry()
                .ConfigureResource(r => r.AddService(name))
                .WithTracing(t => t.AddAspNetCoreInstrumentation(o => o.Filter = c => !c.Request.Path.StartsWithSegments("/health")).AddHttpClientInstrumentation())
                .WithMetrics(m => m.AddAspNetCoreInstrumentation().AddHttpClientInstrumentation().AddMeter(Meter))
                .UseOtlpExporter();
        }

        if (builder.Configuration["APPLICATIONINSIGHTS_CONNECTION_STRING"] is { Length: > 0 } insights)
        {
            var credential = AzureIdentity.Create(builder.Configuration);
            void Send(AzureMonitorExporterOptions o)
            {
                o.ConnectionString = insights;
                o.Credential = credential;
            }

            builder.Logging.AddOpenTelemetry(o => o.AddAzureMonitorLogExporter(Send));
            builder.Services.AddOpenTelemetry()
                .ConfigureResource(r => r.AddService(name))
                .WithTracing(t => t.AddAspNetCoreInstrumentation(o => o.Filter = c => !c.Request.Path.StartsWithSegments("/health")).AddHttpClientInstrumentation().AddAzureMonitorTraceExporter(Send))
                .WithMetrics(m => m.AddAspNetCoreInstrumentation().AddHttpClientInstrumentation().AddMeter(Meter).AddAzureMonitorMetricExporter(Send));
        }

        return builder;
    }

    /// <summary>Adds the health addresses and sign-in. Every other address needs a policy.</summary>
    public static WebApplication BuildService(this WebApplicationBuilder builder, Action<WebApplication>? beforeSignIn = null)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var app = builder.Build();
        app.UseExceptionHandler();
        app.UseStatusCodePages();
        beforeSignIn?.Invoke(app);
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false }).AllowAnonymous();
        app.MapHealthChecks("/health/ready").AllowAnonymous();
        return app;
    }

    private static bool IsHealthy()
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            using var request = new HttpRequestMessage(HttpMethod.Get, "http://127.0.0.1:8080/health/ready");
            using var response = client.Send(request);
            return response.IsSuccessStatusCode;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            return false;
        }
    }
}

public sealed record ServiceName(string Value);
