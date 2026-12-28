using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using OpenAI.Embeddings;
using Quillmere.Platform;

namespace Quillmere.AgentHost;

public sealed record PolicySection(int SectionId, string Code, int VersionNo, string Title, string Heading, string Body, int? WordPlace, int? VectorPlace, double? Distance);

/// <summary>One policy file: a short head with title and owner, then sections that start with "## ".</summary>
public sealed record PolicyFile(string Code, string Title, string Owner, string Hash, IReadOnlyList<(string Heading, string Body)> Sections)
{
    public static PolicyFile Read(string code, string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        text = text.ReplaceLineEndings("\n");
        var parts = text.Split("---\n", 3);
        if (parts.Length != 3)
        {
            throw new FormatException($"{code}: the head with title and owner is missing.");
        }

        var head = parts[1].Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(l => l.Split(": ", 2)).Where(l => l.Length == 2).ToDictionary(l => l[0], l => l[1].Trim());
        var sections = ("\n" + parts[2]).Split("\n## ", StringSplitOptions.RemoveEmptyEntries).Select(s => s.Split('\n', 2)).Where(s => s.Length == 2 && s[1].Trim().Length > 0)
            .Select(s => (s[0].Trim(), s[1].Trim())).ToList();
        return new(code, head["title"], head["owner"], Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text))), sections);
    }
}

/// <summary>Turns text into vectors with the configured model.</summary>
public sealed class Embedder(EmbeddingClient client, string model, string questionPrefix)
{
    private static readonly EmbeddingGenerationOptions Options = new() { Dimensions = 1024 };

    public string Model { get; } = model;

    public Task<string> OfSectionAsync(string text, CancellationToken stop) => EmbedAsync(text, stop);

    public Task<string> OfQuestionAsync(string text, CancellationToken stop) => EmbedAsync(questionPrefix + text, stop);

    private async Task<string> EmbedAsync(string text, CancellationToken stop)
    {
        var result = await client.GenerateEmbeddingAsync(text, Options, stop);
        return JsonSerializer.Serialize(result.Value.ToFloats().ToArray());
    }
}

/// <summary>Finds the policy sections for a question: by words, by meaning, or by words alone when the model is away.</summary>
public sealed partial class PolicySearch(Database database, Embedder embedder, ILogger<PolicySearch> log)
{
    public async Task<IReadOnlyList<PolicySection>> FindAsync(string question, int top, CancellationToken stop)
    {
        string? vector = null;
        try
        {
            vector = await embedder.OfQuestionAsync(question, stop);
        }
        catch (Exception e) when (ModelErrors.IsModelError(e, stop))
        {
            LogWordsOnly(log, e);
        }

        return await database.QueryAsync<PolicySection>(
            "EXEC know.Search @Model, @vector, @words, @top", new { embedder.Model, vector, words = JsonSerializer.Serialize(Words.Of(question).Distinct()), top }, stop);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "No vector for the question. Searching by words only")]
    private static partial void LogWordsOnly(ILogger logger, Exception e);
}

/// <summary>Loads the approved policy files into the database and adds the vectors that are missing.</summary>
public sealed class IndexPolicies(Database database, Embedder embedder, IConfiguration settings, ILogger<IndexPolicies> log) : Loop(TimeSpan.FromMinutes(1), log)
{
    private bool loaded;

    protected override async Task<bool> RunOnceAsync(CancellationToken stop)
    {
        if (!loaded)
        {
            await LoadAsync(stop);
            loaded = true;
        }

        var waiting = await database.QueryAsync<Waiting>("EXEC know.WithoutVector @Model", new { embedder.Model }, stop);
        foreach (var s in waiting)
        {
            var vector = await embedder.OfSectionAsync($"{s.Title}\n{s.Heading}\n{s.Body}", stop);
            await database.CallAsync("know.SaveVector", new { s.SectionId, embedder.Model, Vector = vector }, stop);
        }

        return waiting.Count > 0;
    }

    private async Task LoadAsync(CancellationToken stop)
    {
        var folder = settings["Knowledge:Folder"] ?? "knowledge";
        var codes = new List<string>();
        foreach (var path in Directory.EnumerateFiles(folder, "*.md").Order(StringComparer.Ordinal))
        {
            var file = PolicyFile.Read(Path.GetFileNameWithoutExtension(path), await File.ReadAllTextAsync(path, stop));
            var sections = file.Sections.Select(s =>
            {
                var words = Words.Of($"{file.Title} {s.Heading} {s.Heading} {s.Body}");
                return new { heading = s.Heading, body = s.Body, wordCount = words.Count, words = words.GroupBy(w => w).Select(g => new { word = g.Key, times = g.Count() }) };
            });
            await database.CallAsync("know.SaveDocument", new { file.Code, file.Title, file.Owner, ContentHash = file.Hash, Sections = JsonSerializer.Serialize(sections) }, stop);
            codes.Add(file.Code);
        }

        await database.CallAsync("know.RetireOthers", new { Codes = JsonSerializer.Serialize(codes) }, stop);
    }

    private sealed record Waiting(int SectionId, string Title, string Heading, string Body);
}
