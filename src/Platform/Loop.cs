using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Quillmere.Platform;

/// <summary>Repeats one piece of work. An error is logged and never ends the loop.</summary>
public abstract partial class Loop(TimeSpan pause, ILogger log) : BackgroundService
{
    /// <summary>Returns true when there may be more work waiting.</summary>
    protected abstract Task<bool> RunOnceAsync(CancellationToken stop);

    /// <summary>One run, for a scheduled job. An error ends the job, and the platform reports it.</summary>
    public Task OnceAsync(CancellationToken stop) => RunOnceAsync(stop);

    protected sealed override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        while (!stoppingToken.IsCancellationRequested)
        {
            var more = false;
            try
            {
                more = await RunOnceAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
#pragma warning disable CA1031 // The loop must survive any error.
            catch (Exception e)
#pragma warning restore CA1031
            {
                LogFailed(log, GetType().Name, e);
            }

            if (!more)
            {
                await Task.Delay(pause, stoppingToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "{Work} failed and will run again")]
    private static partial void LogFailed(ILogger logger, string work, Exception e);
}

/// <summary>The same work in both places: on a laptop it runs again and again, in Azure a schedule starts it with --once.</summary>
public static class Job
{
    public static async Task RunJobAsync<T>(this WebApplicationBuilder builder, string[] args)
        where T : Loop
    {
        ArgumentNullException.ThrowIfNull(builder);
        var once = args.Contains("--once");
        builder.Services.AddSingleton<T>();
        if (!once)
        {
            builder.Services.AddHostedService(s => s.GetRequiredService<T>());
        }

        await using var app = builder.BuildService();
        if (!once)
        {
            await app.RunAsync();
            return;
        }

        await app.StartAsync();
        try
        {
            await app.Services.GetRequiredService<T>().OnceAsync(app.Lifetime.ApplicationStopping);
        }
        finally
        {
            // Stopping also sends the last logs and numbers.
            await app.StopAsync();
        }
    }
}
