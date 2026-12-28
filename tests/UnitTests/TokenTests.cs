using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Quillmere.Platform;
using Xunit;

namespace Quillmere.UnitTests;

public class TokenTests
{
    private static readonly string[] Settings = ["--Auth:Mode=TestUsers", "--Auth:TestKey=only-for-this-test-only-for-this-test", "--environment=Local"];
    private static readonly Claim Person = new(TokenClaims.Person, "1");
    private static readonly Claim Scope = new(TokenClaims.Scope, "Other.Read Billing.Use");
    private static readonly Claim Role = new(TokenClaims.Role, "Service");

    [Fact]
    public async Task A_person_is_not_a_service_and_a_service_is_not_a_person()
    {
        Assert.True(await Allowed(Policies.User, Person, Scope));
        Assert.False(await Allowed(Policies.Service, Person, Scope));
        Assert.True(await Allowed(Policies.Service, Person, Role));
        Assert.False(await Allowed(Policies.User, Person, Role));
    }

    [Fact]
    public async Task A_role_does_not_turn_a_person_into_a_service() => Assert.False(await Allowed(Policies.Service, Person, Scope, Role));

    [Fact]
    public async Task Another_scope_is_not_enough() => Assert.False(await Allowed(Policies.User, Person, new(TokenClaims.Scope, "Billing.UseLess")));

    [Fact]
    public void Test_users_are_refused_in_production() =>
        Assert.Throws<InvalidOperationException>(() => Service.Create("test", [Settings[0], Settings[1], "--environment=Production"]));

    private static async Task<bool> Allowed(string policy, params Claim[] claims)
    {
        await using var app = Service.Create("test", Settings).Build();
        var result = await app.Services.GetRequiredService<IAuthorizationService>().AuthorizeAsync(new ClaimsPrincipal(new ClaimsIdentity(claims, "test")), policy);
        return result.Succeeded;
    }
}
