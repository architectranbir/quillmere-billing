using System.ClientModel;

namespace Quillmere.AgentHost;

public static class ModelErrors
{
    /// <summary>True when the model did not answer. False when the caller went away.</summary>
    public static bool IsModelError(Exception e, CancellationToken stop) =>
        e is ClientResultException or HttpRequestException or AggregateException || (e is OperationCanceledException && !stop.IsCancellationRequested);
}
