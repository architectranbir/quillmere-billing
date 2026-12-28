using System.Net;
using Quillmere.Sap;
using Xunit;

namespace Quillmere.UnitTests;

public sealed class SapClientTests
{
    private static readonly SapBill Bill = new("QB-1-1", "P1", null, []);

    private static async Task<PostResult> PostAsync(Func<HttpResponseMessage> answer)
    {
        using var handler = new Fake(answer);
        using var http = new HttpClient(handler) { BaseAddress = new Uri("http://sap/") };
        return await new SapClient(http).PostBillAsync(Bill, TestContext.Current.CancellationToken);
    }

    [Theory]
    [InlineData(HttpStatusCode.UnprocessableEntity, PostOutcome.Refused)]
    [InlineData(HttpStatusCode.ServiceUnavailable, PostOutcome.Later)]
    [InlineData(HttpStatusCode.InternalServerError, PostOutcome.Unknown)]
    [InlineData(HttpStatusCode.GatewayTimeout, PostOutcome.Unknown)]
    [InlineData(HttpStatusCode.Conflict, PostOutcome.Unknown)]
    public async Task Each_status_has_one_meaning(HttpStatusCode status, PostOutcome expected) =>
        Assert.Equal(expected, (await PostAsync(() => new HttpResponseMessage(status) { Content = new StringContent("{\"message\":\"No\"}") })).Outcome);

    [Fact]
    public async Task A_lost_answer_is_unknown_and_never_a_retry() =>
        Assert.Equal(PostOutcome.Unknown, (await PostAsync(() => throw new HttpRequestException("lost"))).Outcome);

    [Fact]
    public async Task Success_without_a_document_number_is_unknown() =>
        Assert.Equal(PostOutcome.Unknown, (await PostAsync(() => new HttpResponseMessage(HttpStatusCode.Created) { Content = new StringContent("{}") })).Outcome);

    private sealed class Fake(Func<HttpResponseMessage> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => Task.FromResult(answer());
    }
}
