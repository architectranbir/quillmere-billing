using System.Data;
using System.Text.Json;
using Quillmere.Platform;
using Quillmere.Sap;

namespace Quillmere.SyncWorker;

/// <summary>Copies projects and assignments from SAP to our database.</summary>
public sealed class ProjectSync(SapClient sap, Database database)
{
    /// <summary>Returns false when SAP no longer has the project.</summary>
    public async Task<bool> CopyProjectAsync(string projectId, CancellationToken stop)
    {
        var project = await sap.ProjectAsync(projectId, stop);
        if (project is null)
        {
            await database.ExecuteAsync("UPDATE sap.Project SET IsDeleted = 1, SyncedAt = SYSUTCDATETIME() WHERE ProjectId = @projectId AND IsDeleted = 0", new { projectId }, stop);
            return false;
        }

        await database.CallAsync("sap.ApplyProject", new { Project = project }, stop);
        return true;
    }

    /// <summary>Returns false when we do not know the user.</summary>
    public async Task<bool> CopyAssignmentsAsync(int userId, CancellationToken stop)
    {
        var partner = await database.SingleAsync<string>("SELECT SapPartnerId FROM sec.AppUser WHERE UserId = @userId AND IsActive = 1", new { userId }, stop);
        if (partner is null)
        {
            return false;
        }

        var assignments = await sap.AssignmentsAsync(partner, stop);
        var json = JsonSerializer.Serialize(assignments, JsonSerializerOptions.Web);
        await database.CallAsync("sec.ApplyAssignments", new { UserId = userId, Assignments = json }, stop);
        return true;
    }
}
