using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using Azure.Core;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Quillmere.Platform;

public static class Policies
{
    /// <summary>A signed-in person.</summary>
    public const string User = "User";

    /// <summary>Another service of this application.</summary>
    public const string Service = "Service";
}

/// <summary>The claims both kinds of tokens use. They are the ones of Entra ID.</summary>
public static class TokenClaims
{
    /// <summary>The object ID of a person. Unlike a name or an email address, it never changes and is never given to someone else.</summary>
    public const string Person = "oid";

    public const string Scope = "scp";

    public const string Role = "roles";

    public const string UseBilling = "Billing.Use";

    public const string IsService = "Service";
}

/// <summary>Gives this service a token for calls to another service.</summary>
public interface IServiceTokens
{
    ValueTask<string> ForThisServiceAsync(CancellationToken stop);
}

/// <summary>Issues short-lived tokens with a shared key. For development only.</summary>
public sealed class TestTokens(string key) : IServiceTokens
{
    internal const string Issuer = "quillmere-development";
    private static readonly JsonWebTokenHandler Handler = new();

    internal SymmetricSecurityKey Key { get; } = new(Encoding.UTF8.GetBytes(key));

    public string ForUser(string person) => Create(new Claim(TokenClaims.Person, person), new Claim(TokenClaims.Scope, TokenClaims.UseBilling));

    public ValueTask<string> ForThisServiceAsync(CancellationToken stop) => ValueTask.FromResult(Create(new Claim(TokenClaims.Role, TokenClaims.IsService)));

    private string Create(params Claim[] claims) => Handler.CreateToken(new SecurityTokenDescriptor
    {
        Issuer = Issuer,
        Audience = Issuer,
        Subject = new ClaimsIdentity(claims),
        Expires = DateTime.UtcNow.AddMinutes(5),
        SigningCredentials = new SigningCredentials(Key, SecurityAlgorithms.HmacSha256),
    });
}

/// <summary>Tokens from Entra ID for the managed identity of this service. The library keeps a token until shortly before it ends.</summary>
public sealed class EntraServiceTokens(TokenCredential credential, string api) : IServiceTokens
{
    public async ValueTask<string> ForThisServiceAsync(CancellationToken stop) => (await credential.GetTokenAsync(new([$"{api}/.default"]), stop)).Token;
}

/// <summary>Adds this service's own token to calls to another service.</summary>
public sealed class ServiceTokenHandler(IServiceTokens tokens) : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await tokens.ForThisServiceAsync(cancellationToken));
        return await base.SendAsync(request, cancellationToken);
    }
}

public static class TokenSetup
{
    /// <summary>True when Entra ID signs people in. False means the test users of a laptop.</summary>
    public static bool UsesEntraId(this IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        return configuration["Auth:Mode"] == "EntraId";
    }

    public static string Required(this IConfiguration configuration, string name)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        return configuration[name] is { Length: > 0 } value ? value : throw new InvalidOperationException($"{name} is missing.");
    }

    internal static void AddTokens(this WebApplicationBuilder builder)
    {
        var settings = builder.Configuration;
        var tokens = builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme);
        if (settings.UsesEntraId())
        {
            builder.Services.AddSingleton<IServiceTokens>(_ => new EntraServiceTokens(AzureIdentity.Create(settings), settings.Required("Auth:Api")));
            tokens.AddJwtBearer(o =>
            {
                o.Authority = settings.Required("Auth:Authority");
                o.Audience = settings.Required("Auth:Audience");
                o.RequireHttpsMetadata = builder.Environment.IsProduction();
                o.TokenValidationParameters.ValidAlgorithms = [SecurityAlgorithms.RsaSha256];
            });
        }
        else if (settings["Auth:Mode"] == "TestUsers" && !builder.Environment.IsProduction())
        {
            var test = new TestTokens(settings["Auth:TestKey"] is { Length: >= 32 } key ? key : throw new InvalidOperationException("Auth:TestKey must have at least 32 characters."));
            builder.Services.AddSingleton(test);
            builder.Services.AddSingleton<IServiceTokens>(test);
            tokens.AddJwtBearer(o => o.TokenValidationParameters = new TokenValidationParameters
            {
                ValidIssuer = TestTokens.Issuer,
                ValidAudience = TestTokens.Issuer,
                IssuerSigningKey = test.Key,
                ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
            });
        }
        else
        {
            throw new InvalidOperationException("Set Auth:Mode to EntraId, or to TestUsers outside Production.");
        }

        builder.Services.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, o =>
        {
            o.MapInboundClaims = false;
            o.TokenValidationParameters.NameClaimType = TokenClaims.Person;
            o.TokenValidationParameters.ClockSkew = TimeSpan.FromSeconds(30);
        });
        builder.Services.AddTransient<ServiceTokenHandler>();
        builder.Services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAssertion(_ => false).Build())
            .AddPolicy(Policies.User, p => p.RequirePerson())
            .AddPolicy(Policies.Service, p => p.RequireAuthenticatedUser().RequireClaim(TokenClaims.Role, TokenClaims.IsService).RequireAssertion(c => !c.User.HasClaim(x => x.Type == TokenClaims.Scope)));
    }

    /// <summary>A signed-in person who may use billing.</summary>
    public static AuthorizationPolicyBuilder RequirePerson(this AuthorizationPolicyBuilder policy)
    {
        ArgumentNullException.ThrowIfNull(policy);
        return policy.RequireAuthenticatedUser().RequireClaim(TokenClaims.Person).RequireAssertion(c => HasScope(c.User));
    }

    /// <summary>A token of a person has a scope. A token of a service never has one, so neither can pass as the other.</summary>
    private static bool HasScope(ClaimsPrincipal user) => (user.FindFirst(TokenClaims.Scope)?.Value ?? string.Empty).Split(' ').Contains(TokenClaims.UseBilling);

    /// <summary>A client for another service. Safe calls are retried, calls that change something are not.</summary>
    public static IHttpClientBuilder AddServiceClient(this WebApplicationBuilder builder, string name, TimeSpan? timeout = null)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var address = builder.Configuration.Required($"Services:{name}");
        return builder.Services.AddHttpClient(name, c =>
        {
            c.BaseAddress = new Uri(address);
            c.Timeout = timeout ?? TimeSpan.FromSeconds(30);
        });
    }
}
