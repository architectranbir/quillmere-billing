using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Agents.AI;
using Quillmere.Platform;

namespace Quillmere.AgentHost;

/// <param name="Document">The file name in the folder knowledge.</param>
public sealed record SourceView(int Number, string Document, string Title, string Section, string Version, string Text);

/// <param name="Kind">Data: from the data by code. Model: written by the model and checked. Refused, HeldBack or Off: no model text.</param>
public sealed record AnswerView(string Answer, string Kind, IReadOnlyList<SourceView> Sources);

/// <summary>One question: quick answer from data, or search, one model call and a check of the result.</summary>
public sealed partial class Assistant(AIAgent agent, PolicySearch search, Database database, IConfiguration settings, ILogger<Assistant> log)
{
    private const int Candidates = 8;
    private const int Sections = 3;

    private readonly string model = settings["Ai:Model"]!;

    public async Task<AnswerView> AskAsync(string signInName, int? billId, string data, string question, CancellationToken stop)
    {
        var watch = Stopwatch.StartNew();
        if (await SettingAsync("AssistantEnabled", stop) == 0)
        {
            return await DoneAsync(new("The assistant is switched off. Billing works without it.", "Off", []), null, 0, 0);
        }

        if (Answer.IsNotAQuestion(question))
        {
            return await DoneAsync(new(Answer.OnlyExplain, "Refused", []), null, 0, 0);
        }

        using var json = JsonDocument.Parse(data);
        if (Quick.Answer(json.RootElement, question) is { } quick)
        {
            return await DoneAsync(new(quick, "Data", []), null, 0, 0);
        }

        try
        {
            var policies = await SelectAsync(question, await SettingAsync("AssistantRerank", stop) == 1, stop);
            var response = await agent.RunAsync(Answer.Message(data, policies, question), cancellationToken: stop);
            var input = (int)(response.Usage?.InputTokenCount ?? 0);
            var output = (int)(response.Usage?.OutputTokenCount ?? 0);
            if (Answer.Check(data, policies, question, response.Text) is not { } good)
            {
                return await DoneAsync(new(Answer.NotReliable, "HeldBack", [.. policies.Select(View)]), policies, input, output);
            }

            return await DoneAsync(new(good.Text, "Model", [.. good.Sources.Select(n => View(policies[n - 1], n - 1))]), policies, input, output);
        }
        catch (Exception e) when (ModelErrors.IsModelError(e, stop))
        {
            await DoneAsync(new(string.Empty, "Failed", []), null, 0, 0);
            throw;
        }

        async Task<AnswerView> DoneAsync(AnswerView view, List<PolicySection>? policies, int input, int output)
        {
            await database.CallAsync("ops.LogAssistant", new
            {
                SignInName = signInName, BillId = billId, Outcome = view.Kind, Model = policies is null ? null : model, Answer.PromptVersion,
                Sources = policies is null ? null : string.Join(' ', policies.Select(p => $"{p.Code}.{p.VersionNo}#{p.SectionId}")), InputTokens = input, OutputTokens = output, Milliseconds = (int)watch.ElapsedMilliseconds,
            }, CancellationToken.None);
            return view;
        }
    }

    public async Task<IReadOnlyList<SourceView>> FindAsync(string question, bool rerank, CancellationToken stop) => [.. (await SelectAsync(question, rerank, stop)).Select(View)];

    private async Task<List<PolicySection>> SelectAsync(string question, bool rerank, CancellationToken stop)
    {
        var found = await search.FindAsync(question, Candidates, stop);
        if (rerank && found.Count > Sections)
        {
            found = await RerankAsync(found, question, stop);
        }

        return [.. found.Take(Sections)];
    }

    private static SourceView View(PolicySection p, int index) => new(index + 1, p.Code, p.Title, p.Heading, $"Version {p.VersionNo}", p.Body);

    /// <summary>Asks the model to order the candidates. If its answer is not clear, the search order stays.</summary>
    private async Task<IReadOnlyList<PolicySection>> RerankAsync(IReadOnlyList<PolicySection> found, string question, CancellationToken stop)
    {
        var list = string.Join('\n', found.Select((s, i) => $"{i + 1}. {s.Title}, {s.Heading}: {s.Body}"));
        AgentResponse response;
        try
        {
            response = await agent.RunAsync($"Order these policy sections by how well they answer the question. Reply only with the numbers of the best three, for example: 4, 1, 6\n\n{list}\n\nQuestion: {question}", cancellationToken: stop);
        }
        catch (Exception e) when (ModelErrors.IsModelError(e, stop))
        {
            LogNoOrder(log, e);
            return found;
        }

        var order = Digits().Matches(response.Text).Select(m => int.Parse(m.Value, System.Globalization.CultureInfo.InvariantCulture)).Where(n => n >= 1 && n <= found.Count).Distinct().Take(Sections).ToList();
        LogOrder(log, string.Join(' ', order));
        return order.Count == 0 ? found : [.. order.Select(n => found[n - 1]), .. found.Where((_, i) => !order.Contains(i + 1))];
    }

    private async Task<decimal> SettingAsync(string code, CancellationToken stop) => await database.SingleAsync<decimal?>("SELECT ref.CurrentSetting(@code)", new { code }, stop) ?? 0;

    [GeneratedRegex(@"\d{1,2}")]
    private static partial Regex Digits();

    [LoggerMessage(Level = LogLevel.Warning, Message = "Reranking failed. The search order stays")]
    private static partial void LogNoOrder(ILogger logger, Exception e);

    [LoggerMessage(Level = LogLevel.Information, Message = "Order after reranking: {Order}")]
    private static partial void LogOrder(ILogger logger, string order);
}
