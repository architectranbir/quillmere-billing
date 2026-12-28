using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Quillmere.Platform;

/// <summary>Repeats one piece of work. An error is logged and never ends the loop.</summary>
public abstract partial class Loop(TimeSpan pause, ILogger log) : BackgroundService
{
    /// <summary>Returns true when there may be more work waiting.</summary>
    protected abstract Task<bool> RunOnceAsync(CancellationToken stop);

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
