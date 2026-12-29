using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Azure.Core;
using Azure.Identity;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Options;
using Quillmere.Platform;

namespace Quillmere.BillingApp;

/// <summary>Gives the token of the signed-in person for calls to the services. The browser never sees it.</summary>
public delegate ValueTask<string> PersonToken(HttpContext http);

/// <summary>Sign-in with the test users of a laptop.</summary>
public static class TestSignIn
{
    public static void AddTestSignIn(this WebApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.Services.AddSingleton<PersonToken>(s => http => ValueTask.FromResult(s.GetRequiredService<TestTokens>().ForUser(http.User.Identity!.Name!)));
    }

    public static void MapTestSignIn(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        var users = app.Configuration.GetSection("Auth:TestUsers").Get<TestUser[]>() ?? [];
        app.MapGet("/auth/options", () => new { TestUsers = users }).AllowAnonymous();
        app.MapPost("/auth/sign-in", async (SignIn request, HttpContext context, NewSession session, CancellationToken stop) =>
        {
            if (users.FirstOrDefault(u => u.SignInName == request.SignInName) is not { } user)
            {
                return Results.Problem("Unknown test user.", statusCode: StatusCodes.Status400BadRequest);
            }

            await context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, NewSession.For(user.SignInName));
            await session.StartAsync(user.SignInName, stop);
            return Results.NoContent();
        }).AllowAnonymous();
        app.MapPost("/auth/sign-out", async (HttpContext context) =>
        {
            await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return new { Next = (string?)null };
        }).AllowAnonymous();
    }

    private sealed record TestUser(string SignInName, string DisplayName, string Description);

    private sealed record SignIn(string SignInName);
}

/// <summary>Sign-in with Entra ID: authorization code with PKCE. The managed identity proves who we are, so there is no client secret.</summary>
public static class EntraSignIn
{
    private const string AssertionType = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
    private const string Exchange = "api://AzureADTokenExchange/.default";
    private static readonly string[] Kept = ["access_token", "refresh_token", "expires_at"];

    public static void AddEntraSignIn(this WebApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var settings = builder.Configuration;
        var credential = AzureIdentity.Create(settings);
        builder.Services.AddSingleton(credential);
        builder.Services.AddSingleton<PersonToken>(_ => async http => await http.GetTokenAsync("access_token") ?? string.Empty);
        ShareCookieKeys(builder, credential);

        builder.Services.AddAuthentication().AddOpenIdConnect(o =>
        {
            o.Authority = settings.Required("Auth:Authority");
            o.ClientId = settings.Required("Auth:ClientId");
            o.RequireHttpsMetadata = builder.Environment.IsProduction();
            o.ResponseType = "code";
            o.ResponseMode = "query";
            o.CallbackPath = "/auth/callback";
            o.SignInScheme = CookieAuthenticationDefaults.AuthenticationScheme;
            o.SaveTokens = true;
            o.MapInboundClaims = false;
            o.Scope.Clear();
            foreach (var scope in new[] { "openid", "profile", "offline_access", $"{settings.Required("Auth:Api")}/{TokenClaims.UseBilling}" })
            {
                o.Scope.Add(scope);
            }

            // The answer comes back as a normal page load, so these short-lived cookies do not need to work inside other sites.
            foreach (var cookie in new[] { o.CorrelationCookie, o.NonceCookie })
            {
                cookie.SameSite = SameSiteMode.Lax;
                cookie.SecurePolicy = builder.Environment.IsProduction() ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
            }

            o.Events.OnRedirectToIdentityProvider = c =>
            {
                c.ProtocolMessage.RedirectUri = settings.Required("Auth:PublicAddress").TrimEnd('/') + o.CallbackPath;
                return Task.CompletedTask;
            };
            o.Events.OnAuthorizationCodeReceived = async c =>
            {
                c.TokenEndpointRequest!.ClientAssertionType = AssertionType;
                c.TokenEndpointRequest.ClientAssertion = await AssertionAsync(credential, c.HttpContext.RequestAborted);
            };
            o.Events.OnTicketReceived = async c =>
            {
                // The cookie keeps only what is needed: who it is, and the tokens.
                var person = c.Principal?.FindFirstValue(TokenClaims.Person) ?? throw new InvalidOperationException("The sign-in has no object ID.");
                c.Principal = NewSession.For(person);
                c.Properties!.StoreTokens(c.Properties!.GetTokens().Where(t => Kept.Contains(t.Name)).ToArray());
                await c.HttpContext.RequestServices.GetRequiredService<NewSession>().StartAsync(person, c.HttpContext.RequestAborted);
            };
            o.Events.OnRemoteFailure = c =>
            {
                c.HttpContext.RequestServices.GetRequiredService<ILogger<NewSession>>().SignInFailed(c.Failure);
                c.Response.Redirect("/#failed");
                c.HandleResponse();
                return Task.CompletedTask;
            };
        });
        builder.Services.Configure<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme, o => o.Events.OnValidatePrincipal = RefreshAsync);
    }

    public static void MapEntraSignIn(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        app.MapGet("/auth/options", () => new { TestUsers = (string?)null }).AllowAnonymous();
        app.MapGet("/auth/start", () => Results.Challenge(new() { RedirectUri = "/" }, [OpenIdConnectDefaults.AuthenticationScheme])).AllowAnonymous();
        app.MapPost("/auth/sign-out", async (HttpContext context, IOptionsMonitor<OpenIdConnectOptions> options) =>
        {
            await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            var entra = await options.Get(OpenIdConnectDefaults.AuthenticationScheme).ConfigurationManager!.GetConfigurationAsync(context.RequestAborted);
            return new { Next = $"{entra.EndSessionEndpoint}?post_logout_redirect_uri={Uri.EscapeDataString(app.Configuration.Required("Auth:PublicAddress"))}" };
        }).AllowAnonymous();
    }

    /// <summary>Several copies of this service must read each other's cookies, so they share one key ring.</summary>
    private static void ShareCookieKeys(WebApplicationBuilder builder, TokenCredential credential)
    {
        if (builder.Configuration["CookieKeys:Blob"] is { Length: > 0 } blob)
        {
            builder.Services.AddDataProtection().SetApplicationName("billing-app")
                .PersistKeysToAzureBlobStorage(new Uri(blob), credential)
                .ProtectKeysWithAzureKeyVault(new Uri(builder.Configuration.Required("CookieKeys:VaultKey")), credential);
        }
        else if (builder.Environment.IsProduction())
        {
            throw new InvalidOperationException("CookieKeys:Blob is missing.");
        }
    }

    private static async Task<string> AssertionAsync(TokenCredential credential, CancellationToken stop) => (await credential.GetTokenAsync(new([Exchange]), stop)).Token;

    /// <summary>Gets a new token shortly before the old one ends. When Entra ID refuses, for example because the person has left, the session is over.</summary>
    private static async Task RefreshAsync(CookieValidatePrincipalContext context)
    {
        var stop = context.HttpContext.RequestAborted;
        var ends = DateTimeOffset.Parse(context.Properties.GetTokenValue("expires_at") ?? "2000-01-01", CultureInfo.InvariantCulture);
        if (ends > DateTimeOffset.UtcNow.AddMinutes(5))
        {
            return;
        }

        var services = context.HttpContext.RequestServices;
        var options = services.GetRequiredService<IOptionsMonitor<OpenIdConnectOptions>>().Get(OpenIdConnectDefaults.AuthenticationScheme);
        try
        {
            var entra = await options.ConfigurationManager!.GetConfigurationAsync(stop);
            using var body = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "refresh_token",
                ["client_id"] = options.ClientId!,
                ["refresh_token"] = context.Properties.GetTokenValue("refresh_token") ?? string.Empty,
                ["scope"] = string.Join(' ', options.Scope),
                ["client_assertion_type"] = AssertionType,
                ["client_assertion"] = await AssertionAsync(services.GetRequiredService<TokenCredential>(), stop),
            });
            using var response = await options.Backchannel.PostAsync(new Uri(entra.TokenEndpoint), body, stop);
            if (response.IsSuccessStatusCode)
            {
                using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(stop));
                var root = json.RootElement;
                context.Properties.UpdateTokenValue("access_token", root.GetProperty("access_token").GetString()!);
                context.Properties.UpdateTokenValue("expires_at", DateTimeOffset.UtcNow.AddSeconds(root.GetProperty("expires_in").GetInt32()).ToString("o", CultureInfo.InvariantCulture));
                if (root.TryGetProperty("refresh_token", out var next))
                {
                    context.Properties.UpdateTokenValue("refresh_token", next.GetString()!);
                }

                context.ShouldRenew = true;
                return;
            }

            if ((int)response.StatusCode is >= 400 and < 500)
            {
                context.RejectPrincipal();
                return;
            }
        }
        catch (Exception e) when (e is HttpRequestException or AuthenticationFailedException or InvalidOperationException)
        {
            services.GetRequiredService<ILogger<NewSession>>().SignInFailed(e);
        }

        // Entra ID could not be reached. The old token still works until it ends.
        if (ends <= DateTimeOffset.UtcNow)
        {
            context.RejectPrincipal();
        }
    }
}

/// <summary>The names of the two ways in: with the cookie of a session, or as a person in either way.</summary>
public static class Session
{
    public const string SignedIn = "SignedIn";

    public const string Person = "Person";
}

/// <summary>What happens after every sign-in, whoever did it.</summary>
public sealed class NewSession(Database database, SyncClient sync)
{
    /// <summary>The cookie carries the same claims as a token of a person, so one policy covers both.</summary>
    public static ClaimsPrincipal For(string person) => new(new ClaimsIdentity(
        [new Claim(TokenClaims.Person, person), new Claim(TokenClaims.Scope, TokenClaims.UseBilling)], CookieAuthenticationDefaults.AuthenticationScheme, TokenClaims.Person, null));

    /// <summary>Reads the assignments from SAP, so a project that is new there shows at once.</summary>
    public async Task StartAsync(string person, CancellationToken stop)
    {
        var userId = await database.SingleAsync<int?>("SELECT UserId FROM sec.AppUser WHERE SignInName = @person AND IsActive = 1", new { person }, stop);
        if (userId is not { } id)
        {
            return;
        }

        try
        {
            await sync.AssignmentsAsync(id, stop);
        }
        catch (StopException)
        {
            // Sign-in still works. Old assignments are refused later by themselves.
        }
    }
}

internal static partial class SignInLog
{
    [LoggerMessage(Level = LogLevel.Warning, Message = "Sign-in with Entra ID failed")]
    public static partial void SignInFailed(this ILogger logger, Exception? e);
}
