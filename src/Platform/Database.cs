using System.Data;
using Dapper;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace Quillmere.Platform;

/// <summary>Opens connections with the database user of this service.</summary>
/// <param name="connectionString">The database.</param>
/// <param name="person">Who asks, when the service works for people. The database then shows only the projects of that person.</param>
public sealed class Database(string connectionString, Func<int?>? person = null)
{
    public async Task<SqlConnection> OpenAsync(CancellationToken stop)
    {
        var connection = new SqlConnection(connectionString);
        try
        {
            await connection.OpenAsync(stop);
            if (person?.Invoke() is { } userId)
            {
                // The pool clears this value before the connection is used again.
                await connection.ExecuteAsync(new CommandDefinition("EXEC sys.sp_set_session_context N'UserId', @userId, @read_only = 1", new { userId }, cancellationToken: stop));
            }

            return connection;
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }

    public async Task<IReadOnlyList<T>> QueryAsync<T>(string sql, object? values, CancellationToken stop)
    {
        await using var c = await OpenAsync(stop);
        return (await c.QueryAsync<T>(new CommandDefinition(sql, values, cancellationToken: stop))).AsList();
    }

    public async Task<T?> SingleAsync<T>(string sql, object? values, CancellationToken stop)
    {
        await using var c = await OpenAsync(stop);
        return await c.QuerySingleOrDefaultAsync<T>(new CommandDefinition(sql, values, cancellationToken: stop));
    }

    public async Task<int> ExecuteAsync(string sql, object? values, CancellationToken stop)
    {
        await using var c = await OpenAsync(stop);
        return await c.ExecuteAsync(new CommandDefinition(sql, values, cancellationToken: stop));
    }

    /// <summary>Runs a stored procedure and returns its output value.</summary>
    public async Task<T> CallAsync<T>(string procedure, object values, string output, CancellationToken stop)
    {
        var p = new DynamicParameters(values);
        p.Add(output, dbType: typeof(T) == typeof(string) ? DbType.String : DbType.Int32, direction: ParameterDirection.Output, size: 100);
        await using var c = await OpenAsync(stop);
        await c.ExecuteAsync(new CommandDefinition(procedure, p, commandType: CommandType.StoredProcedure, cancellationToken: stop));
        return p.Get<T>(output);
    }

    public async Task CallAsync(string procedure, object values, CancellationToken stop)
    {
        await using var c = await OpenAsync(stop);
        await c.ExecuteAsync(new CommandDefinition(procedure, values, commandType: CommandType.StoredProcedure, cancellationToken: stop));
    }
}

public static class DatabaseSetup
{
    public static void AddDatabase(this WebApplicationBuilder builder, Func<IServiceProvider, int?>? person = null)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var text = builder.Configuration.GetConnectionString("Billing") ?? throw new InvalidOperationException("ConnectionStrings:Billing is missing.");
        builder.Services.AddSingleton(s => new Database(text, person is null ? null : () => person(s)));
        builder.Services.AddHealthChecks().AddCheck<DatabaseCheck>("database");
    }

    private sealed class DatabaseCheck(Database database) : IHealthCheck
    {
        public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default)
        {
            try
            {
                await database.SingleAsync<int>("SELECT 1", null, cancellationToken);
                return HealthCheckResult.Healthy();
            }
            catch (SqlException e)
            {
                return HealthCheckResult.Unhealthy("No connection.", e);
            }
        }
    }
}
