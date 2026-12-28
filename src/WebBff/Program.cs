using System.Net.Http.Headers;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Quillmere.Platform;
using Quillmere.WebBff;
using Yarp.ReverseProxy.Configuration;
using Yarp.ReverseProxy.Transforms;

var builder = Service.Create("web-bff", args);

// In production the web application firewall ends HTTPS, so the request itself does not show it.
var secure = builder.Environment.IsProduction() ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "quillmere";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = secure;
    o.ExpireTimeSpan = TimeSpan.FromHours(8);
    o.Events.OnRedirectToLogin = c => Status(c.Response, StatusCodes.Status401Unauthorized);
    o.Events.OnRedirectToAccessDenied = c => Status(c.Response, StatusCodes.Status403Forbidden);
});
var signedIn = new AuthorizationPolicyBuilder(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser().Build();
builder.Services.AddAuthorizationBuilder().AddPolicy("SignedIn", signedIn);

builder.AddServiceClient("billing-api");
builder.Services.AddSingleton<NewSession>();
var entra = builder.Configuration.UsesEntraId();
if (entra)
{
    builder.AddEntraSignIn();
}
else
{
    builder.AddTestSignIn();
}

builder.Services.AddReverseProxy()
    .LoadFromMemory(
        [Route("billing-api", "/api/{**rest}"), Route("agent-host", "/assistant/{**rest}")],
        [Cluster("billing-api"), Cluster("agent-host")])
    .AddTransforms(t => t.AddRequestTransform(async r =>
    {
        // The browser only has a cookie. The token for the services is added here.
        var token = await r.HttpContext.RequestServices.GetRequiredService<PersonToken>()(r.HttpContext);
        r.ProxyRequest.Headers.Remove("Cookie");
        r.ProxyRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
    }));

var app = builder.BuildService(PublicFiles);

if (entra)
{
    app.MapEntraSignIn();
}
else
{
    app.MapTestSignIn();
}

app.MapReverseProxy();
app.MapFallbackToFile("index.html").AllowAnonymous();
app.Run();

// Security headers on everything, and the screens themselves, which hold no data.
static void PublicFiles(WebApplication app)
{
    app.Use(async (context, next) =>
    {
        var h = context.Response.Headers;
        h.ContentSecurityPolicy = "default-src 'self'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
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
