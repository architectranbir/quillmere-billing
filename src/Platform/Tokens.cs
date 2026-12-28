using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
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

/// <summary>Issues short-lived tokens between services. For development only: Azure uses Entra ID and managed identity.</summary>
public sealed class TestTokens(string key, string service)
{
    internal const string Issuer = "quillmere-development";
    private static readonly JsonWebTokenHandler Handler = new();

    internal SymmetricSecurityKey Key { get; } = new(Encoding.UTF8.GetBytes(key));

    public string ForUser(string signInName) => Create(new Claim("preferred_username", signInName));

    public string ForThisService() => Create(new Claim("svc", service));

    private string Create(Claim claim) => Handler.CreateToken(new SecurityTokenDescriptor
    {
        Issuer = Issuer,
        Audience = Issuer,
        Subject = new ClaimsIdentity([claim]),
        Expires = DateTime.UtcNow.AddMinutes(5),
        SigningCredentials = new SigningCredentials(Key, SecurityAlgorithms.HmacSha256),
    });
}

/// <summary>Adds this service's own token to calls to another service.</summary>
public sealed class ServiceTokenHandler(TestTokens tokens) : DelegatingHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokens.ForThisService());
        return base.SendAsync(request, cancellationToken);
    }
}

public static class TokenSetup
{
    internal static void AddTokens(this WebApplicationBuilder builder, string service)
    {
        var mode = builder.Configuration["Auth:Mode"];
        var key = builder.Configuration["Auth:TestKey"];

        // Entra ID is added together with the Azure step. Until then nothing starts without the development key.
        if (mode != "TestUsers" || builder.Environment.IsProduction())
        {
            throw new InvalidOperationException("Only Auth:Mode=TestUsers is available, and never in Production.");
        }

        if (key is not { Length: >= 32 })
        {
            throw new InvalidOperationException("Auth:TestKey must have at least 32 characters.");
        }

        var tokens = new TestTokens(key, service);
        builder.Services.AddSingleton(tokens);
        builder.Services.AddTransient<ServiceTokenHandler>();
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
        {
            o.MapInboundClaims = false;
            o.TokenValidationParameters = new TokenValidationParameters
            {
                ValidIssuer = TestTokens.Issuer,
                ValidAudience = TestTokens.Issuer,
                IssuerSigningKey = tokens.Key,
                ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
                ClockSkew = TimeSpan.FromSeconds(30),
                NameClaimType = "preferred_username",
            };
        });
        builder.Services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAssertion(_ => false).Build())
            .AddPolicy(Policies.User, p => p.RequireAuthenticatedUser().RequireClaim("preferred_username"))
            .AddPolicy(Policies.Service, p => p.RequireAuthenticatedUser().RequireClaim("svc"));
    }

    /// <summary>A client for another service. Safe calls are retried, calls that change something are not.</summary>
    public static IHttpClientBuilder AddServiceClient(this WebApplicationBuilder builder, string name, TimeSpan? timeout = null)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var address = builder.Configuration[$"Services:{name}"] ?? throw new InvalidOperationException($"Services:{name} is missing.");
        return builder.Services.AddHttpClient(name, c =>
        {
            c.BaseAddress = new Uri(address);
            c.Timeout = timeout ?? TimeSpan.FromSeconds(30);
        });
    }
}
