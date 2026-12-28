using System.Net.Http.Headers;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Quillmere.Platform;
using Yarp.ReverseProxy.Configuration;
using Yarp.ReverseProxy.Transforms;

var builder = Service.Create("web-bff", args);
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "quillmere";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    o.ExpireTimeSpan = TimeSpan.FromHours(8);
    o.Events.OnRedirectToLogin = c => Status(c.Response, StatusCodes.Status401Unauthorized);
    o.Events.OnRedirectToAccessDenied = c => Status(c.Response, StatusCodes.Status403Forbidden);
});
var signedIn = new AuthorizationPolicyBuilder(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser().Build();
builder.Services.AddAuthorizationBuilder().AddPolicy("SignedIn", signedIn);

builder.AddServiceClient("billing-api");

builder.Services.AddReverseProxy()
    .LoadFromMemory(
        [Route("billing-api", "/api/{**rest}"), Route("agent-host", "/assistant/{**rest}")],
        [Cluster("billing-api"), Cluster("agent-host")])
    .AddTransforms(t => t.AddRequestTransform(r =>
    {
        // The browser only has a cookie. The token for the services is made here, for this person, for five minutes.
        var name = r.HttpContext.User.Identity!.Name!;
        var token = r.HttpContext.RequestServices.GetRequiredService<TestTokens>().ForUser(name);
        r.ProxyRequest.Headers.Remove("Cookie");
        r.ProxyRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return ValueTask.CompletedTask;
    }));

var app = builder.BuildService(PublicFiles);

// Test users for development. Entra ID replaces these addresses in Azure.
var users = builder.Configuration.GetSection("Auth:TestUsers").Get<TestUser[]>() ?? [];
app.MapGet("/auth/users", () => users).AllowAnonymous();
app.MapPost("/auth/sign-in", async (SignIn request, HttpContext context, TestTokens tokens, IHttpClientFactory clients, CancellationToken stop) =>
{
    if (users.FirstOrDefault(u => u.SignInName == request.SignInName) is not { } user)
    {
        return Results.Problem("Unknown test user.", statusCode: StatusCodes.Status400BadRequest);
    }

    var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, user.SignInName)], CookieAuthenticationDefaults.AuthenticationScheme);
    await context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    try
    {
        using var signedInNow = new HttpRequestMessage(HttpMethod.Post, "me/signed-in");
        signedInNow.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokens.ForUser(user.SignInName));
        using var response = await clients.CreateClient("billing-api").SendAsync(signedInNow, stop);
    }
    catch (HttpRequestException)
    {
        // Sign-in still works. billing-api refuses old assignments by itself.
    }

    return Results.NoContent();
}).AllowAnonymous();
app.MapPost("/auth/sign-out", async (HttpContext context) =>
{
    await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    return Results.NoContent();
}).AllowAnonymous();

app.MapReverseProxy();
app.MapFallbackToFile("index.html").AllowAnonymous();
app.Run();

// Security headers on everything, and the screens themselves, which hold no data.
static void PublicFiles(WebApplication app)
{
    app.Use(async (context, next) =>
    {
        var h = context.Response.Headers;
        // The hash is that of an empty style element. Fluent UI adds one and fills it from code, so no other inline style is allowed.
        h.ContentSecurityPolicy = "default-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
        h.XContentTypeOptions = "nosniff";
        h["Referrer-Policy"] = "no-referrer";

        // Another site can make a browser send a request, but it cannot add this header.
        if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) && !context.Request.Headers.ContainsKey("X-Quillmere"))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        await next(context);
    });
    app.UseStaticFiles(new StaticFileOptions
    {
        OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = c.Context.Request.Path.StartsWithSegments("/assets") ? "public, max-age=31536000, immutable" : "no-cache",
    });
}

static Task Status(HttpResponse response, int status)
{
    response.StatusCode = status;
    return Task.CompletedTask;
}

static RouteConfig Route(string cluster, string path) => new RouteConfig
{
    RouteId = cluster,
    ClusterId = cluster,
    AuthorizationPolicy = "SignedIn",
    Match = new RouteMatch { Path = path },
}.WithTransformPathRemovePrefix(path[..path.IndexOf('/', 1)]);

ClusterConfig Cluster(string name) => new()
{
    ClusterId = name,
    Destinations = new Dictionary<string, DestinationConfig> { ["only"] = new() { Address = builder.Configuration[$"Services:{name}"] ?? throw new InvalidOperationException($"Services:{name} is missing.") } },
    HttpRequest = new() { ActivityTimeout = TimeSpan.FromSeconds(150) },
};

internal sealed record TestUser(string SignInName, string DisplayName, string Description);

internal sealed record SignIn(string SignInName);
