using Azure.Core;
using Azure.Identity;
using Microsoft.Extensions.Configuration;

namespace Quillmere.Platform;

/// <summary>The managed identity of this service in Azure. There is no password anywhere.</summary>
public static class AzureIdentity
{
    public static TokenCredential Create(IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        var id = configuration["AZURE_CLIENT_ID"] ?? throw new InvalidOperationException("AZURE_CLIENT_ID is missing.");
        return new ManagedIdentityCredential(ManagedIdentityId.FromUserAssignedClientId(id));
    }
}
